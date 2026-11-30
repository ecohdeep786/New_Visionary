import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { ChevronDown } from "lucide-react";
import "./policy-contents.css";

export default function PolicyContents({ title, sections }) {
  const { pathname, hash } = useLocation();
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const listId = `${pathname.slice(1)}-contents-list`;

  useEffect(() => {
    let frame;
    const headings = sections.map(([id]) => document.getElementById(id)).filter(Boolean);
    function measure() {
      const padding = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
      const margin = headings[0] ? parseFloat(getComputedStyle(headings[0]).scrollMarginTop) || 0 : 0;
      const threshold = padding + margin + 3;
      let id = "";
      for (const heading of headings) {
        if (heading.getBoundingClientRect().top <= threshold) id = heading.id;
      }
      setCurrent(id);
    }
    function schedule() {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(measure);
    }
    schedule();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [sections]);

  return (
    <nav className="policy-contents" aria-label={title}>
      <p className="policy-index-title">{title}</p>
      <button type="button" className="policy-index-toggle" aria-expanded={open} aria-controls={listId} onClick={() => setOpen(!open)}>
        {title}<ChevronDown size={18} aria-hidden="true" />
      </button>
      <ul id={listId} data-open={open}>{sections.map(([id, label]) => (
        <li key={id}><Link to={`${pathname}#${id}`} aria-current={current === id || !current && hash === "#"+id ? "location" : undefined} onClick={() => setOpen(false)}>{label}</Link></li>
      ))}</ul>
    </nav>
  );
}
