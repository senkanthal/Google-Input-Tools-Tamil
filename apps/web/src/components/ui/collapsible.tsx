import { Collapsible as BaseCollapsible } from '@base-ui/react/collapsible';

export function Collapsible(props: BaseCollapsible.Root.Props) {
  return <BaseCollapsible.Root data-slot="collapsible" {...props} />;
}

export function CollapsibleTrigger(props: BaseCollapsible.Trigger.Props) {
  return <BaseCollapsible.Trigger data-slot="collapsible-trigger" {...props} />;
}

export function CollapsibleContent(props: BaseCollapsible.Panel.Props) {
  return <BaseCollapsible.Panel data-slot="collapsible-content" {...props} />;
}
