import { memo, useEffect, useRef, useState } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { Check, Copy } from 'lucide-react';
import 'katex/dist/katex.min.css';

export function CopyText({value,t,code=false}) {
  const [feedback,setFeedback] = useState('');
  const timer = useRef(null);
  useEffect(()=>()=>clearTimeout(timer.current),[]);
  async function copy() {
    try { await navigator.clipboard.writeText(value);setFeedback('copied'); }
    catch { setFeedback('copyError'); }
    clearTimeout(timer.current);
    timer.current=setTimeout(()=>setFeedback(''),2600);
  }
  const label=t(code?'copyCode':'copy');
  return <button className="sa-copy" type="button" onClick={copy} aria-label={feedback?t(feedback):label} title={label}>
    {feedback==='copied'?<Check aria-hidden="true" size={16}/>:<Copy aria-hidden="true" size={16}/>}
    <span aria-live="polite">{feedback?t(feedback):code?label:''}</span>
  </button>;
}

function Block({children,t}) {
  const code = String(children?.props?.children ?? '').replace(/\n$/,'');
  const language=children?.props?.className?.match(/language-([\w.+#-]+)/)?.[1];
  return <div className="sa-code" dir="ltr">
    <div className="sa-code-tools"><span>{language || t('code')}</span><CopyText value={code} t={t} code/></div>
    <pre tabIndex={0}>{children}</pre>
  </div>;
}

const remarkPlugins=[remarkGfm,remarkMath];
const rehypePlugins=[[rehypeKatex,{trust:false,throwOnError:false,strict:'ignore',maxExpand:600,maxSize:12}]];

// Models commonly use TeX bracket delimiters. Leave literal code untouched.
function delimiters(source) {
  return source.replace(/```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|`[^`\n]*`|\\\[([\s\S]*?)\\\]|\\\(([^\n]*?)\\\)/g,
    (match,block,inline)=>block!=null?'\n\n$$\n'+block+'\n$$\n\n':inline!=null?'$'+inline+'$':match);
}

export default memo(function AskAnswer({content,t}) {
  return <div className="sa-markdown" dir="auto">
    <Markdown skipHtml remarkPlugins={remarkPlugins} rehypePlugins={rehypePlugins}
      components={{
        pre:({children})=><Block t={t}>{children}</Block>,
        table:({children})=><div className="sa-table" tabIndex={0} role="region" aria-label={t('table')}><table>{children}</table></div>,
        img:({alt})=>alt || null,
        a:({children,href})=>/^https?:\/\//i.test(href || '')?<a href={href} rel="noreferrer noopener" target="_blank">{children}</a>:children,
      }}>{delimiters(content)}</Markdown>
  </div>;
});
