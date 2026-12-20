import {
  Action,
  ActionPanel,
  Detail,
  Icon,
  Keyboard,
  openExtensionPreferences,
} from '@raycast/api';
import { OpenTalkAction, usePresence } from './raycast-presence';

export default function KitStatus() {
  const { view, formatted, refresh } = usePresence(true);
  const work =
    formatted.active === 'Unknown'
      ? 'Work count unavailable.'
      : formatted.active === '0'
        ? 'No work observed in this sample.'
        : `**${formatted.active} active ${formatted.active === '1' ? 'task' : 'tasks'}**`;
  const context = formatted.detail ? `\n\n*${formatted.detail}*` : '';
  const markdown = `${formatted.source === 'Demo' ? 'DEMO · ' : ''}KIT PRESENCE\n\n# ${formatted.activity}\n\n${work}${context}`;
  return (
    <Detail
      navigationTitle="Kit Status"
      isLoading={view.loading}
      markdown={markdown}
      metadata={
        <Detail.Metadata>
          <Detail.Metadata.Label
            title="Observed"
            text={formatted.lastObserved}
          />
          <Detail.Metadata.Label title="Source" text={formatted.source} />
        </Detail.Metadata>
      }
      actions={
        <ActionPanel>
          <OpenTalkAction />
          <Action
            title="Refresh"
            icon={Icon.ArrowClockwise}
            shortcut={Keyboard.Shortcut.Common.Refresh}
            onAction={refresh}
          />
          <Action.Push
            title="Connection Details"
            icon={Icon.Info}
            target={<ConnectionDetails />}
          />
          <Action
            title="Configure Talk"
            icon={Icon.Gear}
            onAction={openExtensionPreferences}
          />
        </ActionPanel>
      }
    />
  );
}

function ConnectionDetails() {
  const { view, formatted, refresh } = usePresence(true);
  return (
    <Detail
      navigationTitle="Connection Details"
      isLoading={view.loading}
      markdown={`# Connection details\n\nPresence describes observed profile activity. It does not describe microphone or call state.\n\n${formatted.detail ? `**${formatted.detail}**` : ''}\n\nThe status view checks every three seconds. A missing or expired observation means activity is unknown.`}
      metadata={
        <Detail.Metadata>
          <Detail.Metadata.Label title="Source" text={formatted.source} />
          <Detail.Metadata.Label title="Feed" text={formatted.feed} />
          <Detail.Metadata.Label title="Observer" text={formatted.observer} />
          <Detail.Metadata.Separator />
          <Detail.Metadata.Label
            title="Last observation"
            text={formatted.lastObserved}
          />
          <Detail.Metadata.Label
            title="Last response"
            text={formatted.checked}
          />
        </Detail.Metadata>
      }
      actions={
        <ActionPanel>
          <OpenTalkAction />
          <Action
            title="Refresh"
            icon={Icon.ArrowClockwise}
            onAction={refresh}
          />
        </ActionPanel>
      }
    />
  );
}
