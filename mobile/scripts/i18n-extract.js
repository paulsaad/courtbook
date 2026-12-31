// Interface text candidates (Arabic catalogue coverage, __tests__/i18nCatalogue.test.ts): string literals, template
// literals (${} -> {0}) and JSX child runs, minus code-ish strings. Shared by the coverage test and translators.
// Collects interface text candidates from the app's sources: string literals, template literals (${} -> {0}) and JSX
// child sequences (text + expressions -> one template). Prints JSON {key: [file...]}.
const fs=require('fs');
const M=require('path').join(__dirname,'..','node_modules')+'/';
const parser=require(M+'@babel/parser'),traverse=require(M+'@babel/traverse').default;
const SKIP_ATTR=new Set(['testID','variant','name','href','keyboardType','autoComplete','textContentType','autoCapitalize','returnKeyType','icon','accessibilityRole','importantForAccessibility','pointerEvents','resizeMode','contentFit','mode','tone','kind','size','color','id','nativeID','key','role','inputMode','enterKeyHint','dataDetectorType','ellipsizeMode','textBreakStrategy','presentation','animation','sport','glyph','source','uri','route','path','screen','type']);
const SKIP_PROP=new Set(['fontFamily','color','backgroundColor','borderColor','testID','pathname','ev','kind','type','code','id','key','name_key','table','fn','rpc','channel','sound','category','scope','role','status','mode','href','url','uri','screen','route','icon','event']);
const out={};
const add=(s,f)=>{s=s.replace(/\s+/g,' ').trim();if(!s)return;if(!ok(s))return;(out[s]=out[s]||new Set()).add(f)};
function ok(s){
  if(!/[A-Za-z]{2}/.test(s))return false;
  if(/^[a-z0-9_.:\-\/]+$/.test(s))return false;          // identifiers, codes, keys, paths
  if(/^[A-Z0-9_]+$/.test(s))return false;                 // CONSTANTS
  if(/https?:|\.(tsx?|js|json|png|jpg|sql)\b|^\/|\\n|SELECT |select |insert |::|=>|\bnull\b|\bundefined\b|^[\w-]+\.[\w.-]+$/.test(s))return false;
  if(/^(Bearer|application\/|matchslot|courtbook|expo|EXPO_|P0001|PGRST|\d)/i.test(s) && !/ /.test(s))return false;
  if(/^[a-z][a-zA-Z0-9]*$/.test(s))return false;          // camelCase single words
  if(/[{}]/.test(s.replace(/\{\d+\}/g,'')))return false;
  return true;
}
function extract(files){for(const k in out)delete out[k];for(const f of files){
  const src=fs.readFileSync(f,'utf8');let ast;
  try{ast=parser.parse(src,{sourceType:'module',plugins:['typescript','jsx']})}catch(e){continue}
  traverse(ast,{
    ImportDeclaration(p){p.skip()}, ExportNamedDeclaration(p){if(p.node.source)p.skip()},
    TSLiteralType(p){p.skip()}, TSTypeAnnotation(p){p.skip()}, TSTypeAliasDeclaration(p){p.skip()},
    CallExpression(p){const c=p.node.callee;const n=c.name||(c.property&&c.property.name)||'';if(/^(require|log|warn|error|debug|info|add|breadcrumb|captureMessage|throwError|Error|invariant|expect|describe|it|from|rpc|select|eq|channel|on|startsWith|endsWith|includes|split|replace|test|match|getItem|setItem|deleteItemAsync|getItemAsync|setItemAsync|removeItem|push|navigate|replace|setParams)$/.test(n))p.skip()},
    NewExpression(p){if(p.node.callee.name==='Error'||p.node.callee.name==='RegExp')p.skip()},
    ThrowStatement(p){p.skip()},
    JSXAttribute(p){const n=p.node.name.name;if(SKIP_ATTR.has(n)||/^(on[A-Z]|style|testID|accessibility(Role|State|Actions|Value)|aria-)/.test(n))p.skip()},
    ObjectProperty(p){const k=p.node.key.name||p.node.key.value;if(SKIP_PROP.has(k))p.skip()},
    MemberExpression(p){if(p.node.computed&&p.node.property.type==='StringLiteral')p.skip()},
    BinaryExpression(p){if(/^(===|!==|==|!=|in)$/.test(p.node.operator))p.skip()},
    SwitchCase(p){if(p.node.test)p.get('test').skip?.()},
    StringLiteral(p){add(p.node.value,f)},
    TemplateLiteral(p){if(p.parent.type==='TaggedTemplateExpression')return;let s='';p.node.quasis.forEach((q,i)=>{s+=q.value.cooked;if(i<p.node.expressions.length)s+=`{${i}}`});add(s,f);p.skip()},
    JSXElement(p){ // a run of children text + expressions as one template
      const kids=p.node.children;if(!kids.some(k=>k.type==='JSXText'&&/[A-Za-z]{2}/.test(k.value)))return;
      if(kids.some(k=>k.type==='JSXElement'||k.type==='JSXFragment'))
        {kids.forEach(k=>{if(k.type==='JSXText')add(k.value,f)});return}
      let s='',i=0;for(const k of kids){if(k.type==='JSXText')s+=k.value.replace(/\n\s*/g,'');else if(k.type==='JSXExpressionContainer'){if(k.expression.type==='StringLiteral')s+=k.expression.value;else if(k.expression.type!=='JSXEmptyExpression')s+=`{${i++}}`}}
      add(s,f);
    },
    JSXText(p){},
  });
}
const o={};for(const [k,v] of Object.entries(out).sort())o[k]=[...v].map(x=>require('path').relative(require('path').join(__dirname,'..'),x));
return o;}
module.exports={extract,SOURCE_DIRS:['app','components','lib','shared']};

