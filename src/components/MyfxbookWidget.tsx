import React from 'react';

// Same symbol list the original Myfxbook embed script used.
const SYMBOLS = ',1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,17,18,19,20,21,22,23,24,25,26,27,28,29,31,34,36,37,38,40,41,42,43,45,46,47,48,49,50,51,103,107,131,137,1233,1234,1236,1245,1246,1247,1815,1863,1893,2012,2076,2090,2114,2115,2119,2521,2603,2872,3005,3240,3473,5079,5435,5779';

// The official fxOutlook.js script simply builds this iframe and injects it next
// to the script tag. Injecting the script from React (especially under
// StrictMode, which mounts effects twice) makes it inject a second iframe and
// you end up with two "Community Outlook" tables. Rendering the iframe directly
// gives us exactly one instance per mount, with no global timers.
const OUTLOOK_SRC = `https://widgets.myfxbook.com/widgets/outlook.html?type=1&symbols=${SYMBOLS}`;

const MyfxbookWidget: React.FC = () => {
  return (
    <div className="myfxbook-widget-outer" style={{ width: '100%', minHeight: '650px', background: 'transparent' }}>
      <iframe
        title="Myfxbook Community Outlook"
        src={OUTLOOK_SRC}
        width="100%"
        height="650"
        frameBorder={0}
        scrolling="yes"
        style={{ display: 'block', width: '100%', minHeight: '650px', border: 'none' }}
      />
      <div style={{ fontSize: '10px', marginTop: '4px' }}>
        <a
          href="https://www.myfxbook.com"
          title=""
          className="myfxbookLink"
          target="_self"
          rel="noopener"
          style={{ color: '#94a3b8', textDecoration: 'none' }}
        >
          Powered by Myfxbook.com
        </a>
      </div>
    </div>
  );
};

export default MyfxbookWidget;
