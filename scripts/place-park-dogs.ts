/** Update only dog objects; preserve the rest of the edited map. */
import { readFileSync, writeFileSync } from "node:fs";
import { collisionGridFromTiled, isBlockedTile, findPath, tileOf } from "../packages/shared/src/index";
import { PARK_DOGS } from "./lib/park-dogs";
const file="assets/maps/park.json", map=JSON.parse(readFileSync(file,"utf8"));
const grid=collisionGridFromTiled(map,"obstacles"), layer=map.layers.find((l: {name:string})=>l.name==="animals");
const start=tileOf(map.layers.find((l: {name:string})=>l.name==="spawns").objects[0],32);
layer.objects=layer.objects.filter((o: {properties?:{name:string;value:unknown}[]})=>!o.properties?.some(p=>p.name==="kind" && p.value==="dog"));
let id=Math.max(...map.layers.flatMap((l: {objects?:{id:number}[]})=>(l.objects??[]).map(o=>o.id)))+1;
for(const d of PARK_DOGS) {
  let spot: {col:number;row:number}|undefined;
  for(let r=0;r<10 && !spot;r++) for(let dr=-r;dr<=r && !spot;dr++) for(let dc=-r;dc<=r;dc++) {
    const q={col:d.col+dc,row:d.row+dr};
    if(q.col>=0 && q.row>=0 && q.col<grid.cols && q.row<grid.rows && !isBlockedTile(grid,q.col,q.row) && findPath(grid,start,q)) { spot=q; break; }
  }
  if(!spot) throw new Error(`No reachable dog home: ${d.name}`);
  layer.objects.push({id:id++,name:d.name,type:"animal",point:true,x:spot.col*32+16,y:spot.row*32+16,width:0,height:0,rotation:0,visible:true,properties:[
    {name:"kind",type:"string",value:"dog"},{name:"label",type:"string",value:d.label},{name:"coat",type:"string",value:d.coat},{name:"roam",type:"int",value:d.roam},{name:"boldness",type:"float",value:d.boldness},
  ]});
  console.log(d.name,spot);
}
map.nextobjectid=Math.max(map.nextobjectid??0,id);
writeFileSync(file,JSON.stringify(map)+"\n");
