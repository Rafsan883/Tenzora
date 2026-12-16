import fs from 'fs';
const p='src/pages/Browse.jsx';
let s=fs.readFileSync(p,'utf8');
if(s.includes('browse-anixo-exact')){console.log('already patched / no change');process.exit(0)}
const orig=s;
const R=[
 // desktop filter bar 80/12/20
 ['flex h-[88px] overflow-visible rounded-[22px]','browse-anixo-exact flex h-[80px] items-center overflow-visible rounded-[20px]'],
 // desktop search 56
 ['relative flex flex-[2.5] items-center rounded-[16px]','relative flex h-[56px] flex-[2.5] items-center rounded-[14px]'],
 // desktop dropdown buttons 50
 ['flex h-full w-full items-center justify-between px-7','flex h-[50px] w-full items-center justify-between px-7'],
 // desktop panel style + widths
 ["rounded-[14px] border border-white/15 bg-black/[0.58] p-2 shadow-[0_24px_60px_rgba(0,0,0,0.55)] backdrop-blur-[24px] backdrop-saturate-150 ${dd.key === 'genre' ? 'left-1/2 w-[min(1180px,calc(100vw-64px))]",
  "rounded-[24px] border border-white/10 bg-[rgba(13,14,17,0.94)] p-3 shadow-[0_24px_60px_rgba(0,0,0,0.55)] backdrop-blur-[16px] ${dd.key === 'genre' ? 'left-1/2 w-[min(830px,calc(100vw-32px))]"],
 ["dd.key === 'advanced' ? 'right-0 w-[min(560px,calc(100vw-32px))]",
  "dd.key === 'advanced' ? 'right-0 w-[min(512px,calc(100vw-32px))]"],
 [": 'left-0 w-[184px]'",": 'left-0 w-[288px]'"],
 // mobile panel style, types/status 288 capped
 ['rounded-[14px] border border-white/15 bg-black/[0.58] p-2 shadow-[0_24px_60px_rgba(0,0,0,0.55)] backdrop-blur-[24px] backdrop-saturate-150',
  'rounded-[24px] border border-white/10 bg-[rgba(13,14,17,0.94)] p-3 shadow-[0_24px_60px_rgba(0,0,0,0.55)] backdrop-blur-[16px]'],
 [': "right-auto w-[178px]"',': "right-auto w-[min(288px,calc(100vw-20px))]"'],
];
for(const [a,b] of R){ if(!s.includes(a)){console.error('ANCHOR MISSING:',a.slice(0,80));process.exit(1)} s=s.split(a).join(b); }
// items 50 font19 (types/status, desktop+mobile)
s=s.split('min-h-[35px] px-3 py-2 text-left text-[15px] leading-5').join('min-h-[50px] px-4 py-2 text-left text-[19px] leading-6');
s=s.split('min-h-[35px] px-2 py-2 text-left text-[15px] leading-5 transition-all group ${dd.key').join('min-h-[50px] px-4 py-2 text-left text-[19px] leading-6 transition-all group ${dd.key');
// genre chips 150x44 font15.5 : desktop grid fixed chip width via grid cols auto? use w-[150px] h-[44px]
s=s.split('grid grid-cols-5 gap-2').join('grid grid-cols-[repeat(auto-fill,150px)] justify-between gap-2');
s=s.split('min-h-[35px] px-2 py-2 text-left text-[15px] leading-5 transition-all group ${').join('h-[44px] w-[150px] px-3 py-2 text-left text-[15.5px] leading-5 transition-all group ${');
// mobile genre chips height/font, width fluid (3 col)
s=s.split('min-h-[35px] px-2 py-2 text-left text-[15px] leading-5 transition-all group ${\n                                      isIncluded').join('h-[44px] px-3 py-2 text-left text-[15.5px] leading-5 transition-all group ${\n                                      isIncluded');
// mobile chips fluid width (3-col grid)
{const i=s.indexOf('grid grid-cols-3'); if(i>0){const j=s.indexOf('h-[44px] w-[150px]',i); if(j>0) s=s.slice(0,j)+'h-[44px] w-full'+s.slice(j+'h-[44px] w-[150px]'.length);}}
// advanced inner font 15 -> keep labels, bump option text to 19? items spec: season/year selects
s=s.split("text-[15px] leading-5").join("text-[19px] leading-6");
if(!s.includes('w-[288px]')||!s.includes('830px')||!s.includes('512px')||!s.includes('rgba(13,14,17,0.94)')){console.error('VERIFY FAILED');process.exit(1)}
fs.writeFileSync(p+'.bak-browse-anixo-exact',orig);
fs.writeFileSync(p,s);
console.log('patched Browse.jsx anixo-exact; Navbar untouched');
