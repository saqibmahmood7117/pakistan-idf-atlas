export default function DevelopmentCredit() {
  return (
    <div className="development-credit">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/images/uet-peshawar-logo.png" width={44} height={44} alt="UET Peshawar logo" />
      <div className="development-credit-text">
        <span className="development-credit-label">Developed by</span>
        <strong>Engr. Saqib Mahmood</strong>
        <span>NIUIP, UET Peshawar</span>
      </div>
    </div>
  );
}
