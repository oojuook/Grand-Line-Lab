import {useState} from 'react';
import {ImageOff} from 'lucide-react';
import type {Card} from '../cards';
import atlasData from '../data/artwork-atlas.json';
import alvida from '../assets/alvida.webp';import smallAlvida from '../assets/alvida-small.webp';import buggy from '../assets/buggy.webp';
const bundled:Record<string,string>={'EB05-021':alvida,'ST25-001':smallAlvida,'OP09-042':buggy};
export type AtlasEntry={file:string;x:number;y:number;columns:number;rows:number};
const atlases=atlasData as Record<string,AtlasEntry>;
const inlineImages=import.meta.glob('../assets/atlases/*.webp',{eager:true,query:'?inline',import:'default'}) as Record<string,string>;
export function CardImage({card,className=''}:{card:Card;className?:string}){
 const [failed,setFailed]=useState(false);const url=bundled[card.id];const atlas=atlases[card.id];const alt=`${card.name} ${card.id}`;
 if(url&&!failed)return <img src={url} alt={alt} loading="lazy" decoding="async" onError={()=>setFailed(true)} className={`card-image ${className}`}/>;
 if(atlas)return <div role="img" aria-label={alt} className={`card-image card-sprite ${className}`} style={{backgroundImage:`url("${inlineImages[`../assets/atlases/${atlas.file}`]}")`,backgroundSize:`${atlas.columns*100}% ${atlas.rows*100}%`,backgroundPosition:`${atlas.columns===1?0:atlas.x/(atlas.columns-1)*100}% ${atlas.rows===1?0:atlas.y/(atlas.rows-1)*100}%`}}/>;
 return <div className={`card-image image-fallback ${className}`}><ImageOff size={20}/><span>{card.id}</span><small>Image unavailable</small></div>;
}
export function ColorDots({colors=[]}:{colors?:string[]}){return <span className="inline-flex gap-1">{colors.map(color=><span key={color} className={`color-dot color-${color}`} title={color} aria-label={color}/>)}</span>;}
