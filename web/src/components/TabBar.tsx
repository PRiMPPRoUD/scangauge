export type Tab = 'dashboard' | 'scan' | 'charts' | 'settings';

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'scan', label: 'Scan' },
  { id: 'charts', label: 'Charts' },
  { id: 'settings', label: 'Settings' },
];

export function TabBar({
  tab,
  onChange,
}: {
  tab: Tab;
  onChange: (tab: Tab) => void;
}) {
  return (
    <nav className="tabbar" aria-label="Main navigation">
      {TABS.map((item) => (
        <button
          key={item.id}
          className={item.id === tab ? 'active' : ''}
          aria-current={item.id === tab ? 'page' : undefined}
          onClick={() => onChange(item.id)}
        >
          {item.label}
        </button>
      ))}
    </nav>
  );
}
