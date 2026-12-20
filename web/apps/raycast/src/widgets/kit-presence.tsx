import {
  Action,
  ActionPanel,
  Icon,
  LaunchType,
  Widget,
  launchCommand,
} from '@raycast/api';
import { OpenTalkAction, usePresence } from '../raycast-presence';

export default function KitPresence() {
  const { view, formatted } = usePresence(true);
  return (
    <Widget.Stats
      isLoading={view.loading}
      actions={
        <ActionPanel>
          <OpenTalkAction />
          <Action
            title="Check Presence"
            icon={Icon.Info}
            onAction={() =>
              launchCommand({
                name: 'kit-status',
                type: LaunchType.UserInitiated,
              })
            }
          />
        </ActionPanel>
      }
    >
      <Widget.Stats.Item value={formatted.title} title={formatted.subtitle} />
    </Widget.Stats>
  );
}
