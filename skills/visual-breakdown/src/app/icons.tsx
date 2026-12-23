import type { Kind } from '../manifest'

const paths = {
  out: <><circle cx="7" cy="7" r="4.5" /><path d="m10.5 10.5 3 3M5 7h4" /></>,
  in: <><circle cx="7" cy="7" r="4.5" /><path d="m10.5 10.5 3 3M5 7h4M7 5v4" /></>,
  tree: <><rect x="2" y="2" width="5" height="5" rx="1.5" /><rect x="9" y="9" width="5" height="5" rx="1.5" /><path d="M4.500 7v2.500a2 2 0 0 0 2 2H9" /></>,
  reset: <><path d="M3 3.500V6.500h3" /><path d="M3.300 6.500A5.250 5.250 0 1 1 2.750 8.750" /></>,
  sun: <><circle cx="8" cy="8" r="2.750" /><path d="M8 1.500v1M8 13.500v1M1.500 8h1M13.500 8h1M3.400 3.400l.7.7M11.900 11.900l.7.7M3.400 12.600l.7-.7M11.900 4.100l.7-.7" /></>,
  moon: <path d="M13.250 9.500A5.500 5.500 0 0 1 6.500 2.750a5.500 5.500 0 1 0 6.750 6.750Z" />,
  check: <path d="m3 8.500 3.250 3.250L13 5" />,
  token: <path d="M8 2.250 13.750 8 8 13.750 2.250 8Z" />,
  fill: <><circle cx="8" cy="8" r="5.500" /><path d="M8 2.500v11" /></>,
  ink: <path d="M3.500 13 8 3l4.500 10M5.250 9.500h5.500" />,
  shadow: <><rect x="2.500" y="2.500" width="8.500" height="8.500" rx="2" /><path d="M13.500 6v5.500a2 2 0 0 1-2 2H6" /></>,
  corners: <path d="M3 13V8a5 5 0 0 1 5-5h5" />,
  space: <><rect x="2" y="2" width="12" height="12" rx="3" /><rect x="5.500" y="5.500" width="5" height="5" rx="1" /></>,
  'space-left': <><path d="M3 2.500v11" /><rect x="7" y="4.500" width="6.500" height="7" rx="1.500" /></>,
  'space-right': <><path d="M13 2.500v11" /><rect x="2.500" y="4.500" width="6.500" height="7" rx="1.500" /></>,
  'space-x': <><path d="M2.500 2.500v11M13.500 2.500v11" /><rect x="5.500" y="4.500" width="5" height="7" rx="1.500" /></>,
  'space-y': <><path d="M2.500 2.500h11M2.500 13.500h11" /><rect x="4.500" y="5.500" width="7" height="5" rx="1.500" /></>,
  'space-top': <><path d="M2.500 3h11" /><rect x="4.500" y="7" width="7" height="6.500" rx="1.500" /></>,
  'space-bottom': <><path d="M2.500 13h11" /><rect x="4.500" y="2.500" width="7" height="6.500" rx="1.500" /></>,
  line: <><rect x="2.500" y="2.500" width="11" height="11" rx="3" strokeDasharray="2.500 2.200" /></>,
  number: <path d="M6.500 2.500 5 13.500M11 2.500 9.500 13.500M3 6h10.500M2.500 10H13" />,
  search: <><circle cx="7" cy="7" r="4.500" /><path d="m10.500 10.500 3 3" /></>,
  comment: <path d="M8 2.750c3.200 0 5.500 2.100 5.500 4.900S11.200 12.500 8 12.500c-.7 0-1.350-.1-1.950-.28L3 13.500l.85-2.550C3 10.100 2.500 8.950 2.500 7.650c0-2.800 2.300-4.900 5.500-4.900Z" />,
  history: <><path d="M2.750 8a5.250 5.250 0 1 0 1.700-3.870L2.750 5.700" /><path d="M2.750 2.750V5.700H5.700M8 5.250V8l2 1.250" /></>,
  send: <path d="M8 13V3.500M4 7.250 8 3.250l4 4" />,
  question: <path d="M5.750 6a2.250 2.250 0 1 1 3.500 1.870C8.500 8.400 8 8.750 8 9.500M8 12.250v.01" />,
  stuck: <path d="M8 3.500v5.250M8 12v.01" />,
  down: <path d="m4.500 6.250 3.500 3.500 3.500-3.500" />,
  close: <path d="m4.250 4.250 7.500 7.500M11.750 4.250l-7.500 7.500" />,
  link: <><path d="M6.750 9.250a2.750 2.750 0 0 0 3.900 0l2-2a2.750 2.750 0 0 0-3.900-3.900l-.75.75" /><path d="M9.250 6.750a2.750 2.750 0 0 0-3.900 0l-2 2a2.750 2.750 0 0 0 3.900 3.900l.75-.75" /></>,
  gap: <><path d="M2.500 3H4a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H2.500M13.500 3H12a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h1.500M7 8h2" /></>,
  height: <path d="M4 2.500h8M4 13.500h8M8 5v6M6.500 6 8 4.500 9.500 6M6.500 10 8 11.500 9.500 10" />,
  width: <path d="M2.500 4v8M13.500 4v8M5 8h6M6 6.500 4.500 8 6 9.500M10 6.500 11.500 8 10 9.500" />,
  time: <><circle cx="8" cy="8.500" r="5" /><path d="M8 5.750v2.750l1.750 1.250M6.500 1.750h3" /></>,
  dot: <rect x="4.500" y="4.500" width="7" height="7" rx="1" />,
  pitch: <><rect x="1.750" y="6" width="4" height="4" rx=".75" /><rect x="10.250" y="6" width="4" height="4" rx=".75" /><path d="M3.750 3h8.500M3.750 2v2M12.250 2v2" /></>,
  text: <path d="M3 4.500V3h10v1.500M8 3v10M6.500 13h3" />,
  stiffness: <path d="M2 13c3 0 2.500-9 5-9s2 0 7 0" />,
  damping: <path d="M2 13C4 13 4 3 6 3s1.500 6 3 6 1.500-3 2.500-3 1 1.500 2.500 1.500" />,
} satisfies Record<Kind | 'out' | 'in' | 'tree' | 'reset' | 'sun' | 'moon' | 'check' | 'token' | 'search' | 'link' | 'comment' | 'history' | 'send' | 'question' | 'stuck' | 'close' | 'down', React.ReactNode>

export const Icon = ({ name }: { name: keyof typeof paths }) => (
  <svg className="bd-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {paths[name]}
  </svg>
)
