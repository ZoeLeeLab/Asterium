import { useId } from 'react';
import type { Creation } from './creationSpec';

export function Drawing({ paths }: { paths: NonNullable<Creation['art']> }) {
  return <svg className="creation-scene" viewBox="0 0 400 180" aria-hidden="true">
    {paths.map(({ d, fill, stroke }, i) => <path key={i} d={d} fill={fill} stroke={stroke} />)}
  </svg>;
}

export function CreationScene({ card, happy }: { card: Creation; happy: boolean }) {
  const gradient = useId();
  if (card.art) return <Drawing paths={card.art} />;
  if (!card.scene) return null;
  const bunny = card.scene === 'moon';
  return <svg className="creation-scene" viewBox="0 0 400 180" aria-label={bunny ? '月光下的小白兔' : '花田里的小羊'} role="img">
    <defs><linearGradient id={gradient} x2="0" y2="1">
      <stop stopColor={bunny ? '#525d9b' : '#ffdfbd'} /><stop offset="1" stopColor={bunny ? '#e2d5fc' : '#fff7e8'} />
    </linearGradient></defs>
    <rect width="400" height="180" fill={`url(#${gradient})`} />
    {bunny ? <path d="M333 18a23 23 0 1 0 17 32a24 24 0 0 1-17-32" fill="#ffebbb" />
      : <circle cx="326" cy="40" r="22" fill="#fff8cf" />}
    {[[45,54],[329,86],[173,16],[279,44],[89,77],[57,18],[121,34],[370,64],[251,22]].map(([x,y],i) =>
      <path key={i} transform={`translate(${x} ${y}) scale(${i%3 ? .63 : 1})`} d="M0-6Q1-1 5 0Q1 1 0 6Q-1 1-5 0Q-1-1 0-6" fill="#fff7ce" />)}
    <path fill={bunny ? '#d7d7fa' : '#edc3af'} d="M0 112q56-39 152 4Q300 135 400 94v86H0z" />
    <path fill={bunny ? '#f6edfb' : '#ffe1d4'} d="M0 148Q90 119 206 142Q314 119 400 151v29H0z" />
    {[20,46,77,117,292,343,360,385].map((x,i) => <g key={x} transform={`translate(${x} ${130+(i*13)%38}) scale(${i%2 ? .8 : 1})`}>
      <path d="M0-3C-4-13-11-3-5-2C-15 3-4 10-2 4C0 14 10 8 5 3C15 0 7-8 3-4C5-13-4-13 0-3" fill="#fffafb"/><circle r="3" fill="#f9c779"/></g>)}
    <ellipse cx="200" cy="155" rx="59" ry="7" fill="#754e8626"/>
    <g className={happy ? 'creation-pet is-happy' : 'creation-pet'} stroke="#654c62" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" fill="#fffafb">
      <circle cx="235" cy="132" r="11" /><ellipse cx="200" cy="127" rx="32" ry="27"/>
      <ellipse cx="178" cy="149" rx="12" ry="8"/><ellipse cx="222" cy="149" rx="12" ry="8"/>
      {bunny ? <>
        <path d="M176 63C149 9 177 0 193 57Q201 55 208 58C211 5 251 19 225 64C257 83 246 116 201 115C151 116 143 85 176 63Z"/>
        <g fill="#f5b9c1" stroke="none"><ellipse cx="179" cy="43" rx="5" ry="17" transform="rotate(-20 179 43)"/><ellipse cx="220" cy="44" rx="5" ry="17" transform="rotate(16 220 44)"/></g>
      </> : <>
        <path d="M160 70Q119 84 147 105Q133 129 166 133Q182 155 202 133Q220 153 237 131Q270 130 254 103Q274 81 242 73" />
        <ellipse cx="200" cy="87" rx="42" ry="33" fill="#ffe1c7"/>
        <path d="M170 64Q147 53 138 80Q152 89 170 70M230 64Q253 53 262 80Q248 89 230 70" fill="#d89e8b"/>
        <path d="M160 65Q151 45 177 44Q193 23 209 41Q235 31 241 57Q240 83 216 71Q203 84 187 71Q170 83 160 65Z"/>
      </>}
      <g fill="#f5b9c1" stroke="none"><ellipse cx="173" cy="97" rx="7" ry="4"/><ellipse cx="227" cy="97" rx="7" ry="4"/></g>
      {happy ? <path d="M178 90q5-8 10 0m24 0q5-8 10 0" fill="none" strokeWidth="2.4"/> :
        <g fill="#523c50"><ellipse cx="183" cy="89" rx="2.4" ry="3.6"/><ellipse cx="217" cy="89" rx="2.4" ry="3.6"/></g>}
      <path d="M193 97q3 6 7-1q4 7 7 1" fill="none"/><path fill="#654c62" d="M198 94h4l-2 2z"/>
      <path d="M200 120q-19-10-14 7l14-5q18 10 14-7z" fill="#91a5ec"/><circle cx="200" cy="121" r="3" fill="#ffe29d"/>
      {happy && <path d="M254 59C232 46 248 37 254 46C261 34 274 48 254 59" fill="#ffabc4" stroke="#fffafb"/>}
    </g>
  </svg>;
}
