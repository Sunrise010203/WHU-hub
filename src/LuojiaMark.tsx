import {useId} from 'react';

// Original vector interpretation of the reference's multi-eaved campus gate.
export function LuojiaMark() {
  const id=useId();
  return <svg className="luojia-mark" viewBox="0 0 64 64" fill="none" aria-hidden="true">
    <defs><linearGradient id={id} x1="8" y1="4" x2="55" y2="64" gradientUnits="userSpaceOnUse"><stop stopColor="#22624e"/><stop offset="1" stopColor="#0b382c"/></linearGradient></defs>
    <rect x="1" y="1" width="62" height="62" rx="15" fill={`url(#${id})`}/>
    <rect x="1.5" y="1.5" width="61" height="61" rx="14.5" stroke="white" strokeOpacity=".15"/>
    <g fill="#f6faf7">
      <path d="M31 12h2v5h-2zM28 17h8v2h-8zM21 19c5 1 7-1 11-3 4 2 6 4 11 3l-2 4H23z"/>
      <path d="M16 25c7 2 10-2 16-4 6 2 9 6 16 4l-3 5H19zM9 31c7 4 11-2 17-3h12c6 1 10 7 17 3l-3 6H12z"/>
      <path d="M15 37h34v3H15zM14 50h36v3H14zM10 54h44v2H10zM13 40h5v10h-5zM46 40h5v10h-5zM22 40h3v10h-3zM39 40h3v10h-3z"/>
      <path fillRule="evenodd" d="M27 40h10v11H27V40zm2 3v8h6v-8a3 3 0 0 0-6 0z"/>
    </g>
    <path d="M22 24h20M19 31h26M19 38h26" stroke="#0e4031" strokeWidth="1.1"/>
    <path d="M25 34h14M26 26h12" stroke="#f6faf7" strokeWidth="1" strokeDasharray="1 1.5"/>
  </svg>;
}
