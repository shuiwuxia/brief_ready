import { preScan } from "./prescan";
const r = preScan("Need a modern website ASAP, budget is flexible");
console.log(r.matches.map(m => `${m.term} [${m.category}]`));