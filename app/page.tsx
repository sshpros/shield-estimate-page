import { BrandFooter, BrandPlate } from './brand';

export default function Home() {
return (
  <div className="container">
    <div className="hero" style={{ marginTop: 56 }}>
      <BrandPlate />
      <div className="header">
        <h1>Shield Low Voltage</h1>
        <p>Please open the estimate link sent to you via SMS or email.</p>
      </div>
    </div>
    <BrandFooter />
  </div>
);
}
