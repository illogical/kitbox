import {
  Action,
  ActionPanel,
  Icon,
  Keyboard,
  List,
  openExtensionPreferences,
} from '@raycast/api';
import { activityIcons, OpenTalkAction, usePresence } from './raycast-presence';

export default function KitStatus() {
  const { view, formatted, refresh } = usePresence(true);
  const actions = (
    <ActionPanel>
      <OpenTalkAction />
      <Action
        title="Refresh"
        icon={Icon.ArrowClockwise}
        shortcut={Keyboard.Shortcut.Common.Refresh}
        onAction={refresh}
      />
      <Action
        title="Configure Talk"
        icon={Icon.Gear}
        onAction={openExtensionPreferences}
      />
    </ActionPanel>
  );
  const rows = [
    ['Active work', formatted.active],
    ['Presence feed', formatted.feed],
    ['Observer connection', formatted.observer],
    ['Tracking coverage', formatted.coverage],
    ['Last observation', formatted.lastObserved],
    ['Last successful response', formatted.checked],
    ['Source', formatted.source],
  ] as const;
  return (
    <List isLoading={view.loading} searchBarPlaceholder="Filter Kit status">
      <List.Item
        title={formatted.title}
        subtitle={formatted.detail}
        icon={activityIcons[formatted.state]}
        actions={actions}
      />
      {rows.map(([label, value]) => (
        <List.Item
          key={label}
          title={label}
          subtitle={value}
          actions={actions}
        />
      ))}
    </List>
  );
}
