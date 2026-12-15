import assert from 'node:assert/strict';

// A deliberately small DOM surface, built from the shipped HTML. It provides
// real element identity, descendants, attributes, disabled clicks and focus;
// it does not pretend to test CSS layout, WebGL or browser event scheduling.
class FixtureText{
  constructor(text,ownerDocument){this.nodeType=3;this.textContent=text;this.ownerDocument=ownerDocument;this.parentNode=null;}
}
class FixtureElement{
  constructor(tagName,ownerDocument){
    this.nodeType=1;this.tagName=tagName.toLowerCase();this.ownerDocument=ownerDocument;this.parentNode=null;
    this.childNodes=[];this.attributes=new Map();this.listeners=new Map();this.dataset={};this.style={};
    this.className='';this.hidden=false;this.disabled=false;
    const classes=()=>new Set(this.className.split(/\s+/).filter(Boolean));
    const write=values=>{this.className=[...values].join(' ');};
    this.classList={
      contains:value=>classes().has(value),
      add:(...values)=>{const all=classes();values.forEach(value=>all.add(value));write(all);},
      remove:(...values)=>{const all=classes();values.forEach(value=>all.delete(value));write(all);},
      toggle:(value,force)=>{const all=classes(),on=force??!all.has(value);on?all.add(value):all.delete(value);write(all);return on;}
    };
  }
  get children(){return this.childNodes.filter(node=>node.nodeType===1);}
  get textContent(){return this.childNodes.map(node=>node.textContent).join('');}
  set textContent(value){this.replaceChildren(new FixtureText(String(value),this.ownerDocument));}
  get isConnected(){for(let node=this;node;node=node.parentNode)if(node===this.ownerDocument.root)return true;return false;}
  appendChild(node){
    if(node.parentNode)node.parentNode.childNodes=node.parentNode.childNodes.filter(child=>child!==node);
    node.parentNode=this;this.childNodes.push(node);return node;
  }
  append(...nodes){for(const node of nodes)this.appendChild(typeof node==='string'?new FixtureText(node,this.ownerDocument):node);}
  replaceChildren(...nodes){for(const node of this.childNodes)node.parentNode=null;this.childNodes=[];this.append(...nodes);}
  setAttribute(name,value){
    const text=String(value);this.attributes.set(name,text);
    if(name==='id'){
      const previous=this.ownerDocument.ids.get(text);
      assert(!previous||previous===this,`Duplicate HTML id: ${text}`);
      this.id=text;this.ownerDocument.ids.set(text,this);
    }
    if(name==='class')this.className=text;
    if(name==='hidden')this.hidden=true;
    if(name==='disabled')this.disabled=true;
    if(name==='style')for(const entry of text.split(';')){const colon=entry.indexOf(':');if(colon>0)this.style[entry.slice(0,colon).trim()]=entry.slice(colon+1).trim();}
    if(name.startsWith('data-'))this.dataset[name.slice(5).replace(/-([a-z])/g,(_match,letter)=>letter.toUpperCase())]=text;
  }
  getAttribute(name){return name==='class'?this.className:this.attributes.get(name)??null;}
  matches(selector){return selector[0]==='.'?this.classList.contains(selector.slice(1)):selector[0]==='#'?this.id===selector.slice(1):this.tagName===selector.toLowerCase();}
  querySelectorAll(selector){
    const found=[];
    const visit=element=>{for(const child of element.children){if(child.matches(selector))found.push(child);visit(child);}};
    visit(this);return found;
  }
  querySelector(selector){return this.querySelectorAll(selector)[0]??null;}
  addEventListener(type,listener){if(!this.listeners.has(type))this.listeners.set(type,[]);this.listeners.get(type).push(listener);}
  click(){if(!this.disabled)for(const listener of this.listeners.get('click')??[])listener({type:'click',target:this,preventDefault(){}});}
  contains(other){for(let node=other;node;node=node.parentNode)if(node===this)return true;return false;}
  getClientRects(){
    if(!this.isConnected)return[];
    for(let node=this;node;node=node.parentNode)if(node.hidden||node.style?.display==='none')return[];
    return[{}];
  }
  focus(){if(!this.disabled&&this.getClientRects().length)this.ownerDocument.activeElement=this;}
  blur(){if(this.ownerDocument.activeElement===this)this.ownerDocument.activeElement=this.ownerDocument.body;}
}
export class FixtureDocument{
  constructor(html){
    this.ids=new Map();this.root=new FixtureElement('#document',this);this.body=null;
    const stack=[this.root],voidTags=new Set(['area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr']);
    for(const [token] of html.matchAll(/<!--[\s\S]*?-->|<![^>]*>|<\/?[^>]+>|[^<]+/g)){
      if(token.startsWith('<!'))continue;
      if(token.startsWith('</')){
        const tag=token.match(/^<\/\s*([^\s>]+)/)?.[1]?.toLowerCase();
        const index=stack.findLastIndex(element=>element.tagName===tag);
        if(index>0)stack.length=index;
      }else if(token.startsWith('<')){
        const match=token.match(/^<([\w:-]+)([\s\S]*?)\/?>$/);assert(match,`Unsupported fixture tag: ${token}`);
        const element=this.createElement(match[1]);
        for(const attribute of match[2].matchAll(/([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g))element.setAttribute(attribute[1],attribute[2]??attribute[3]??attribute[4]??'');
        stack.at(-1).appendChild(element);if(element.tagName==='body')this.body=element;
        if(!voidTags.has(element.tagName)&&!token.endsWith('/>'))stack.push(element);
      }else stack.at(-1).appendChild(new FixtureText(token,this));
    }
    assert(this.body,'index.html must contain body');this.activeElement=this.body;
  }
  createElement(tag){return new FixtureElement(tag,this);}
  getElementById(id){const element=this.ids.get(id);return element?.isConnected?element:null;}
}

