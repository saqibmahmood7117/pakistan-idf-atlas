// Metadata reader for the chunked NetCDF4 layout used by NASA NEX-GDDP-CMIP6.
// The data slabs are decoded separately so annual files can be streamed.
type ReadBytes = (offset: number, length: number) => Promise<Uint8Array>;
type HeaderMessage = { type: number; value: Uint8Array };

export type NasaArchiveChunk = { offset: number; index: number; size: number; filterMask: number };
export type NasaArchiveVariable = {
  shape: number[];
  chunks: number[];
  bytesPerValue: number;
  attributes: Map<string, string | number>;
  indexAddress: number;
};

const decoder = new TextDecoder();
const signature = [137, 72, 68, 70, 13, 10, 26, 10];
const view = (data: Uint8Array) => new DataView(data.buffer, data.byteOffset, data.byteLength);
const ascii = (data: Uint8Array, start: number, end: number) =>
  decoder.decode(data.subarray(start, end)).split("\0", 1)[0];

function requireLayout(condition: unknown): asserts condition {
  if (!condition) throw new Error("NASA Open Data returned an unsupported NetCDF4 archive layout.");
}

// HDF5 marks an undefined eight-byte file address by setting every bit.
function hasAddress(data: DataView, offset: number) {
  return data.getUint32(offset, true) !== 0xffffffff || data.getUint32(offset + 4, true) !== 0xffffffff;
}

function integer(data: DataView, offset: number, width: number): number {
  requireLayout(Number.isInteger(width) && width >= 1 && width <= 8);
  let value = 0;
  for (let index = width - 1; index >= 0; index -= 1) value = value * 256 + data.getUint8(offset + index);
  requireLayout(Number.isSafeInteger(value));
  return value;
}

async function objectMessages(read: ReadBytes, address: number) {
  const header = await read(address, 40);
  requireLayout(ascii(header, 0, 4) === "OHDR" && header[4] === 2);
  const flags = header[5];
  const lengthWidth = 1 << (flags & 3);
  const lengthOffset = 6 + (flags & 32 ? 16 : 0) + (flags & 16 ? 4 : 0);
  const blocks = [{
    address: address + lengthOffset + lengthWidth,
    length: integer(view(header), lengthOffset, lengthWidth),
    continuation: false,
  }];
  const visited = new Set<number>();
  const messages: HeaderMessage[] = [];
  for (const block of blocks) {
    requireLayout(block.length <= 65_536 && !visited.has(block.address) && visited.size < 24);
    visited.add(block.address);
    const bytes = await read(block.address, block.length);
    const data = view(bytes);
    requireLayout(!block.continuation || ascii(bytes, 0, 4) === "OCHK");
    const end = block.continuation ? bytes.length - 4 : bytes.length;
    const prefix = flags & 4 ? 6 : 4;
    for (let start = block.continuation ? 4 : 0; start + prefix <= end;) {
      const type = bytes[start];
      const length = data.getUint16(start + 1, true);
      start += prefix;
      requireLayout(start + length <= end);
      const value = bytes.subarray(start, start + length);
      if (type === 16) {
        const continuation = view(value);
        blocks.push({
          address: integer(continuation, 0, 8),
          length: integer(continuation, 8, 8),
          continuation: true,
        });
      } else if (type !== 0) {
        messages.push({ type, value });
      }
      start += length;
    }
  }
  return messages;
}

function hardLink(value: Uint8Array) {
  requireLayout(value[0] === 1);
  const flags = value[1];
  let offset = 2;
  if ((flags & 8) && value[offset++] !== 0) return;
  if (flags & 4) offset += 8;
  if (flags & 16) offset += 1;
  const lengthWidth = 1 << (flags & 3);
  const data = view(value);
  const length = integer(data, offset, lengthWidth);
  offset += lengthWidth;
  return { name: ascii(value, offset, offset + length), address: integer(data, offset + length, 8) };
}

function scalarAttribute(value: Uint8Array) {
  if (value[0] !== 3) return;
  const data = view(value);
  const nameEnd = 9 + data.getUint16(2, true);
  const typeEnd = nameEnd + data.getUint16(4, true);
  const valueOffset = typeEnd + data.getUint16(6, true);
  const kind = value[nameEnd] & 15;
  const length = data.getUint32(nameEnd + 4, true);
  const name = ascii(value, 9, nameEnd);
  if (kind === 3) return [name, ascii(value, valueOffset, valueOffset + length)] as const;
  if (kind === 1 && (value[nameEnd + 1] & 1) === 0 && (length === 4 || length === 8)) {
    return [name, length === 4 ? data.getFloat32(valueOffset, true) : data.getFloat64(valueOffset, true)] as const;
  }
}

async function denseAttributes(read: ReadBytes, info: Uint8Array) {
  // NetCDF switches to a fractal heap when a variable has several attributes.
  // NASA's time and pr attributes use managed objects and a leaf name index.
  requireLayout(info[0] === 0);
  const addressOffset = info[1] & 1 ? 4 : 2;
  const fields = view(info);
  if (!hasAddress(fields, addressOffset)) return [];
  const heapAddress = integer(fields, addressOffset, 8);
  const treeAddress = integer(fields, addressOffset + 8, 8);
  const [heap, tree] = await Promise.all([read(heapAddress, 146), read(treeAddress, 38)]);
  requireLayout(ascii(heap, 0, 4) === "FRHP" && heap[4] === 0 && view(heap).getUint16(7, true) === 0);
  requireLayout(ascii(tree, 0, 4) === "BTHD" && tree[4] === 0 && tree[5] === 8 && view(tree).getUint16(12, true) === 0);
  const nameTree = view(tree);
  const count = nameTree.getUint16(24, true);
  const recordSize = nameTree.getUint16(10, true);
  const heapFields = view(heap);
  const idLength = heapFields.getUint16(5, true);
  const offsetWidth = Math.ceil(heapFields.getUint16(128, true) / 8);
  const lengthWidth = idLength - 1 - offsetWidth;
  requireLayout(count > 0 && count <= 24 && recordSize >= idLength && recordSize <= 32 && lengthWidth >= 1);
  const leaf = await read(integer(nameTree, 16, 8), 6 + count * recordSize);
  requireLayout(ascii(leaf, 0, 4) === "BTLF" && leaf[4] === 0 && leaf[5] === 8);

  const width = heapFields.getUint16(110, true);
  const startSize = integer(heapFields, 112, 8);
  const maxDirectSize = integer(heapFields, 120, 8);
  const root = integer(heapFields, 132, 8);
  const rows = heapFields.getUint16(140, true);
  requireLayout(width >= 1 && width <= 8 && rows <= 4 && startSize > 0 && startSize <= 4096);
  const blocks: { address: number; size: number }[] = [];
  if (rows === 0) {
    blocks.push({ address: root, size: startSize });
  } else {
    const prefix = 13 + offsetWidth;
    const table = await read(root, prefix + rows * width * 8);
    requireLayout(ascii(table, 0, 4) === "FHIB" && table[4] === 0);
    const pointers = view(table);
    for (let row = 0; row < rows; row += 1) {
      const size = startSize * 2 ** Math.max(0, row - 1);
      requireLayout(size <= maxDirectSize);
      for (let column = 0; column < width; column += 1) {
        const offset = prefix + (row * width + column) * 8;
        if (hasAddress(pointers, offset))
          blocks.push({ address: integer(pointers, offset, 8), size });
      }
    }
  }
  const direct = await Promise.all(blocks.map(async block => {
    const bytes = await read(block.address, block.size);
    requireLayout(ascii(bytes, 0, 4) === "FHDB" && bytes[4] === 0);
    return { offset: integer(view(bytes), 13, offsetWidth), bytes };
  }));
  const records = view(leaf);
  return Array.from({ length: count }, (_, index) => {
    const entry = 6 + index * recordSize;
    requireLayout(leaf[entry] === 0);
    const offset = integer(records, entry + 1, offsetWidth);
    const length = integer(records, entry + 1 + offsetWidth, lengthWidth);
    const block = direct.find(({ offset: start, bytes }) => offset >= start && offset + length <= start + bytes.length);
    requireLayout(block);
    return block.bytes.subarray(offset - block.offset, offset - block.offset + length);
  });
}

async function readVariable(read: ReadBytes, address: number, needsAttributes: boolean): Promise<NasaArchiveVariable> {
  const messages = await objectMessages(read, address);
  const shape = messages.find(message => message.type === 1)?.value;
  const type = messages.find(message => message.type === 3)?.value;
  const layout = messages.find(message => message.type === 8)?.value;
  const filters = messages.find(message => message.type === 11)?.value;
  requireLayout(shape?.[0] === 2 && type && layout && filters);
  const rank = shape[1];
  const bytesPerValue = view(type).getUint32(4, true);
  requireLayout((rank === 1 || rank === 3) && (bytesPerValue === 4 || bytesPerValue === 8));
  requireLayout((type[0] & 15) === 1 && (type[1] & 1) === 0);
  requireLayout(layout[0] === 3 && layout[1] === 2 && layout[2] === rank + 1);
  requireLayout(filters[0] === 2 && filters[1] === 2 && view(filters).getUint16(2, true) === 2 &&
    view(filters).getUint16(6, true) === 1 && view(filters).getUint32(8, true) === bytesPerValue &&
    view(filters).getUint16(12, true) === 1 && view(filters).getUint16(16, true) === 1);
  const attributes = new Map<string, string | number>();
  const attributeMessages = messages.filter(message => message.type === 12).map(message => message.value);
  const attributeInfo = messages.find(message => message.type === 21)?.value;
  if (attributeInfo && needsAttributes) {
    attributeMessages.push(...await denseAttributes(read, attributeInfo));
  }
  for (const value of attributeMessages) {
    const attribute = scalarAttribute(value);
    if (attribute) attributes.set(attribute[0], attribute[1]);
  }
  return {
    shape: Array.from({ length: rank }, (_, index) => integer(view(shape), 4 + index * 8, 8)),
    chunks: Array.from({ length: rank }, (_, index) => view(layout).getUint32(11 + index * 4, true)),
    bytesPerValue,
    attributes,
    indexAddress: integer(view(layout), 3, 8),
  };
}

export async function nasaArchiveVariables(read: ReadBytes) {
  const header = await read(0, 48);
  requireLayout(signature.every((byte, index) => header[index] === byte));
  requireLayout((header[8] === 2 || header[8] === 3) && header[9] === 8 && header[10] === 8);
  // Files published on NASA Open Data have a zero base address.
  requireLayout(integer(view(header), 12, 8) === 0);
  const root = await objectMessages(read, integer(view(header), 36, 8));
  const links = new Map<string, number>();
  for (const message of root) {
    if (message.type !== 6) continue;
    const link = hardLink(message.value);
    if (link) links.set(link.name, link.address);
  }
  const variables = await Promise.all(["time", "lat", "lon", "pr"].map(async name => {
    const address = links.get(name);
    requireLayout(address !== undefined);
    return readVariable(read, address, name === "time" || name === "pr");
  }));
  const [time, lat, lon, pr] = variables;
  requireLayout(time.shape.length === 1 && lat.shape.length === 1 && lon.shape.length === 1 && pr.shape.length === 3);
  requireLayout(pr.shape[0] === time.shape[0] && pr.shape[1] === lat.shape[0] && pr.shape[2] === lon.shape[0]);
  requireLayout(pr.shape[0] >= 360 && pr.shape[0] <= 366 && pr.shape[1] === 600 && pr.shape[2] === 1440);
  requireLayout(pr.chunks[0] === 1 && pr.chunks[1] === pr.shape[1] && pr.chunks[2] === pr.shape[2]);
  requireLayout([time, lat, lon].every(axis => axis.chunks[0] >= axis.shape[0] && axis.chunks[0] <= 2048));
  return { time, lat, lon, pr };
}

export async function nasaArchiveChunks(read: ReadBytes, variable: NasaArchiveVariable) {
  // HDF5 v1 raw-data B-tree. Each key ends with the datatype-size dimension.
  const rank = variable.shape.length;
  const keyLength = 8 + 8 * (rank + 1);
  const entryLength = keyLength + 8;
  const visited = new Set<number>();
  async function readNode(address: number, depth: number): Promise<NasaArchiveChunk[]> {
    requireLayout(depth <= 3 && !visited.has(address) && visited.size < 32);
    visited.add(address);
    const header = await read(address, 24);
    requireLayout(ascii(header, 0, 4) === "TREE" && header[4] === 1);
    const level = header[5];
    const count = view(header).getUint16(6, true);
    requireLayout(level <= 3 && count > 0 && count <= 128);
    const entries = view(await read(address + 24, count * entryLength));
    const children = Array.from({ length: count }, (_, index) => {
      const entry = index * entryLength;
      return { entry, offset: integer(entries, entry + keyLength, 8) };
    });
    if (level > 0) return (await Promise.all(children.map(child => readNode(child.offset, depth + 1)))).flat();
    return children.map(({ entry, offset }) => {
      const size = entries.getUint32(entry, true);
      const filterMask = entries.getUint32(entry + 4, true);
      const index = integer(entries, entry + 8, 8);
      requireLayout(size > 0 && size <= 4_000_000 && filterMask <= 3);
      for (let position = 1; position <= rank; position += 1)
        requireLayout(integer(entries, entry + 8 + position * 8, 8) === 0);
      return { offset, index, size, filterMask };
    });
  }
  const ordered = (await readNode(variable.indexAddress, 0)).sort((a, b) => a.index - b.index);
  const expected = rank === 3 ? variable.shape[0] : 1;
  requireLayout(ordered.length === expected && ordered.every((chunk, index) => chunk.index === index));
  return ordered;
}
