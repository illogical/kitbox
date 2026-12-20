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
  const { view, formatted } = usePresence(false);
  return (
    <Widget.Status
      isLoading={view.loading}
      title={formatted.title}
      subtitle={formatted.subtitle}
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
    />
  );
}
