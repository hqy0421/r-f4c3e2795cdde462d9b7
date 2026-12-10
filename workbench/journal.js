const limit = 100;

export class Journal {
  constructor(clock = () => new Date()) {
    this.clock = clock;
    this.events = [];
    this.sequence = 0;
  }

  append(action, subject, detail, impacts = null) {
    this.sequence += 1;
    this.events.push({
      sequence: this.sequence,
      time: this.clock().toISOString(),
      action,
      subject,
      detail,
      impacts
    });
    if (this.events.length > limit) {
      this.events.shift();
    }
  }

  view(action = "all") {
    const events = this.events.filter(event => action === "all" || event.action === action);
    const actions = [...new Set(this.events.map(event => event.action))].sort();
    const first = this.events[0];
    return {
      actions,
      retained: this.events.length,
      discarded: first ? first.sequence - 1 : 0,
      items: events.slice().reverse()
    };
  }
}
