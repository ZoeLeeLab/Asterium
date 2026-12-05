import type { ComponentPropsWithoutRef } from 'react';

export function SwitchInput(props: Omit<ComponentPropsWithoutRef<'input'>, 'type' | 'role' | 'className'>) {
  return <input {...props} className="switch-control" type="checkbox" role="switch" />;
}
