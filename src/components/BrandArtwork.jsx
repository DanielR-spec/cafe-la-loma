import BrandMark from './BrandMark';

const PackageMockup = ({ weight, size }) => (
  <div className={`artwork-pouch ${size}`} aria-hidden="true">
    <span className="pouch-seal" />
    <BrandMark className="pouch-brand-mark" />
    <span className="pouch-brand-name">Café La Loma</span>
    <span className="pouch-variety">CATURRA</span>
    <span className="pouch-format">MOLIDO · {weight}</span>
  </div>
);

const BrandArtwork = () => (
  <div
    className="brand-artwork"
    role="img"
    aria-label="Ilustración conceptual de una montaña al amanecer y dos empaques de Café La Loma"
  >
    <svg className="artwork-landscape" viewBox="0 0 1280 600" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id="loma-sunrise-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#e6a548" />
          <stop offset=".42" stopColor="#c9753d" />
          <stop offset=".72" stopColor="#536b70" />
          <stop offset="1" stopColor="#1d302d" />
        </linearGradient>
        <linearGradient id="loma-sunrise-shade" x1="0" y1="0" x2="1" y2="0">
          <stop stopColor="#172421" stopOpacity=".92" />
          <stop offset=".47" stopColor="#172421" stopOpacity=".58" />
          <stop offset="1" stopColor="#172421" stopOpacity=".06" />
        </linearGradient>
        <radialGradient id="loma-sun-glow">
          <stop stopColor="#ffe39a" stopOpacity=".75" />
          <stop offset="1" stopColor="#ffd67b" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="1280" height="600" fill="url(#loma-sunrise-sky)" />
      <circle cx="805" cy="175" r="136" fill="url(#loma-sun-glow)" />
      <circle cx="805" cy="175" r="61" fill="#ffd67b" opacity=".9" />
      <path d="M0 117c113-58 190 26 297-7 87-27 140-83 220-42 57 29 80 65 156 31 48-21 83-27 125-5v73H0Z" fill="#f4c575" opacity=".42" />
      <path d="m0 351 127-105 85 47 128-122 147 142 103-68 108 98 112-147 144 150 97-68 129 91v231H0Z" fill="#60766e" />
      <path d="m0 400 181-122 113 95 145-146 145 171 121-106 130 143 131-120 120 96 194-110v199H0Z" fill="#394f47" />
      <path d="m0 459 170-99 112 63 135-96 132 111 134-77 142 101 112-86 119 75 124-58v207H0Z" fill="#263a34" />
      <path d="M0 505c170-66 270-41 410-71 143-31 251 19 388-6 184-33 298-6 482-60v232H0Z" fill="#172421" />
      <path d="M0 467c181-57 275-20 418-54s246 15 384-13 302 3 478-53" fill="none" stroke="#e6b761" strokeOpacity=".36" strokeWidth="2" />
      <path d="M0 493c175-50 275-12 417-46s248 10 388-16 300-1 475-46" fill="none" stroke="#d7bc82" strokeOpacity=".2" strokeWidth="1.2" />
      <rect width="1280" height="600" fill="url(#loma-sunrise-shade)" />
    </svg>
    <div className="artwork-package-group">
      <PackageMockup weight="250 g" size="pouch-small" />
      <PackageMockup weight="500 g" size="pouch-large" />
    </div>
    <span className="artwork-caption">EMPAQUE CONCEPTUAL · DISPONIBILIDAD POR CONFIRMAR</span>
  </div>
);

export default BrandArtwork;
