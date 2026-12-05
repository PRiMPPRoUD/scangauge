import { useState } from 'react';

const PAGES = [
  {
    title: 'Welcome to ScanGauge 3',
    body: 'Photograph your gauge screen and keep a history of every value.',
  },
  {
    title: 'Read any tab',
    body: 'ScanGauge tabs 1, 2, and 3 are supported. OCR finds the numbers; you choose what to save.',
  },
  {
    title: 'Trends and alerts',
    body: 'See how values change over time and get notified when a threshold is crossed.',
  },
];

export function Onboarding({ onDone }: { onDone: () => void }) {
  const [page, setPage] = useState(0);
  const isLast = page === PAGES.length - 1;

  return (
    <div className="onboarding">
      <div className="onboarding-card">
        <h1>{PAGES[page].title}</h1>
        <p>{PAGES[page].body}</p>

        <div className="onboarding-dots" aria-hidden="true">
          {PAGES.map((_, index) => (
            <span key={index} className={index === page ? 'dot active' : 'dot'} />
          ))}
        </div>

        <button
          className="primary"
          onClick={() => (isLast ? onDone() : setPage(page + 1))}
        >
          {isLast ? 'Get Started' : 'Next'}
        </button>
      </div>
    </div>
  );
}
