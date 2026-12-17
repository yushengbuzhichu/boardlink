/**
 * Compact view for a directed harness tree. A branched assembly can be viewed
 * in one panel without changing its electrical graph. Never drop a back-edge:
 * non-trees, disconnected inputs or dense panels use the full per-port view.
 */
export function treeLayout(s){
  if(s.boards.length<3||s.boards.length>10||s.harnesses.length!==s.boards.length-1)return null;
  const map=new Map(s.boards.map(b=>[b.id,{board:b,children:[],incoming:null}]));
  const unit=k=>map.get(k.split('/')[0]);
  for(const h of s.harnesses){
    const a=unit(h.from),b=unit(h.to);
    if(!a||!b||a===b||b.incoming||a.children.length>=3||h.wires.length>18)return null;
    a.children.push(h);b.incoming=h;
  }
  const roots=[...map.values()].filter(n=>!n.incoming);
  if(roots.length!==1)return null;
  let leaves=0,depth=0;
  const seen=new Set();
  function visit(node,x){
    if(seen.has(node))return;
    seen.add(node);node.level=x;depth=Math.max(depth,x);
    const children=node.children.map(h=>unit(h.to));
    for(const child of children)visit(child,x+1);
    node.row=children.length?(children[0].row+children.at(-1).row)/2:leaves++;
  }
  visit(roots[0],0);
  if(seen.size!==map.size||depth>3||leaves>4)return null;
  const width=960,height=Math.max(370,leaves*152+32),boxWidth=depth===3?156:184;
  const pitch=(width-40-boxWidth)/depth;
  const rowHeight=(height-32)/leaves;
  const nodes=[...map.values()].map(n=>{
    const height=n.children.length===3?130:112;
    const x=20+n.level*pitch,cy=16+rowHeight*(n.row+.5);
    return {id:n.board.id,board:n.board,x,y:cy-height/2,cy,width:boxWidth,height};
  });
  const get=id=>nodes.find(n=>n.id===id.split('/')[0]);
  const links=s.harnesses.map(h=>{
    const a=get(h.from),b=get(h.to),siblings=map.get(a.id).children;
    const y=a.cy+(siblings.indexOf(h)-(siblings.length-1)/2)*(siblings.length===3?39:52);
    return {h,x:a.x+a.width,y,toX:b.x,toY:b.cy};
  });
  return {nodes,links,width,height};
}
