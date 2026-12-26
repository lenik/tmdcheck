export type StateStyle = {
  font_family: string;
  font_size: string;
  bold: boolean;
  italic: boolean;
  strikethrough: boolean;
  underline: boolean;
  color: string;
  background: string;
};

export type StateStyles = {
  open: StateStyle;
  hover: StateStyle;
  done: StateStyle;
  closed: StateStyle;
  canceled: StateStyle;
  time: StateStyle;
  overdue: StateStyle;
  due_now: StateStyle;
  urgent: StateStyle;
  due_soon: StateStyle;
  current: StateStyle;
  today: StateStyle;
  tomorrow: StateStyle;
  this_week: StateStyle;
  future: StateStyle;
  unscheduled: StateStyle;
  due: StateStyle;
  plan: StateStyle;
};
