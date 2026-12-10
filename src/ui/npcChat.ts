import type { NpcReply } from '../ai/types';
import type { NpcInfoView, NpcView } from './contracts';
import { clear, h, setClass } from './dom';
import { tierBadge } from './icons';

const MAX_CHARS = 200;

const MOOD_LABEL: Record<NpcReply['mood'], string> = {
  friendly: 'FRIENDLY',
  neutral: 'NEUTRAL',
  annoyed: 'ANNOYED',
  scared: 'SCARED',
  amused: 'AMUSED',
};

const ACTION_LABEL: Partial<Record<NpcReply['action'], string>> = {
  offer_gig: 'Offered you a gig',
  discount: 'Gave you a discount',
  tip_off: 'Gave you a tip-off',
  refuse: 'Refused',
  lower_heat: 'Called in a favour: heat lowered',
};

function hue(name: string): number {
  let n = 0;
  for (let i = 0; i < name.length; i++) n = (n * 31 + name.charCodeAt(i)) % 360;
  return n;
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');
}

/**
 * NPC chat dialog: portrait placeholder (initials on a colour derived from the name), conversation log, quick-reply
 * buttons, a free-text field (200 chars), a typing indicator while the reply is pending and a mood indicator.
 * Esc closes the dialog. Keys typed here never reach the game (the input controller ignores text fields).
 */
export class NpcChat {
  readonly element: HTMLElement;

  private readonly portrait = h('div', { class: 'portrait' });
  private readonly nameEl = h('div', { class: 'chat-name' });
  private readonly roleEl = h('div', { class: 'chat-role' });
  private readonly mood = h('div', { class: 'mood mood-neutral', text: 'NEUTRAL' });
  private readonly log = h('div', { class: 'chat-log' });
  private readonly quick = h('div', { class: 'chat-quick' });
  private readonly input: HTMLInputElement;
  private readonly count = h('span', { class: 'chat-count', text: `0/${MAX_CHARS}` });
  private readonly sendBtn: HTMLButtonElement;
  private readonly typing = h('div', { class: 'chat-msg npc typing hidden' }, h('span'), h('span'), h('span'));
  private npc: NpcInfoView | null = null;
  private waiting = false;

  constructor(
    private readonly npcs: NpcView,
    private readonly onClose: () => void,
    private readonly onReply?: (npc: NpcInfoView, reply: NpcReply) => void,
  ) {
    this.input = h('input', { class: 'chat-input', type: 'text', maxlength: MAX_CHARS, placeholder: 'Say something...', autocomplete: 'off', spellcheck: 'false' });
    this.sendBtn = h('button', { class: 'btn', type: 'button', text: 'SEND', onclick: () => this.submit() });
    this.input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        e.preventDefault();
        this.submit();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.onClose();
      }
    });
    this.input.addEventListener('input', () => {
      this.count.textContent = `${this.input.value.length}/${MAX_CHARS}`;
    });
    this.element = h(
      'div',
      { class: 'overlay chat hidden', role: 'dialog', 'aria-label': 'Conversation' },
      h(
        'div',
        { class: 'panel chat-panel' },
        h('div', { class: 'chat-head' }, this.portrait, h('div', { class: 'chat-who' }, this.nameEl, this.roleEl), this.mood, h('button', { class: 'btn ghost small', type: 'button', text: 'ESC', onclick: () => this.onClose() })),
        this.log,
        this.quick,
        h('div', { class: 'chat-compose' }, this.input, this.count, this.sendBtn),
      ),
    );
  }

  get isOpen(): boolean {
    return !this.element.classList.contains('hidden');
  }

  open(npc: NpcInfoView): void {
    this.npc = npc;
    this.waiting = false;
    const hu = hue(npc.name);
    this.portrait.textContent = initials(npc.name);
    this.portrait.style.background = `linear-gradient(135deg, hsl(${hu} 80% 55%), hsl(${(hu + 60) % 360} 80% 35%))`;
    this.nameEl.textContent = npc.name;
    this.roleEl.textContent = npc.role.toUpperCase();
    this.setMood('neutral');
    clear(this.log);
    this.log.append(this.typing);
    setClass(this.typing, 'hidden', true);
    this.input.value = '';
    this.count.textContent = `0/${MAX_CHARS}`;
    clear(this.quick);
    for (const q of npc.quickReplies) this.quick.append(h('button', { class: 'btn ghost chip', type: 'button', text: q, onclick: () => this.say(q) }));
    setClass(this.element, 'hidden', false);
    this.setBusy(false);
    window.setTimeout(() => this.input.focus(), 30);
  }

  close(): void {
    setClass(this.element, 'hidden', true);
    this.input.blur();
    this.npc = null;
  }

  private submit(): void {
    const text = this.input.value.trim().slice(0, MAX_CHARS);
    if (!text) return;
    this.input.value = '';
    this.count.textContent = `0/${MAX_CHARS}`;
    void this.say(text);
  }

  private async say(text: string): Promise<void> {
    const npc = this.npc;
    if (!npc || this.waiting) return;
    this.addMessage('player', text);
    this.setBusy(true);
    setClass(this.typing, 'hidden', false);
    this.log.append(this.typing);
    this.scroll();
    try {
      const reply = await this.npcs.talk(npc.id, text);
      if (this.npc !== npc) return;
      setClass(this.typing, 'hidden', true);
      this.addMessage('npc', reply.text, reply);
      this.setMood(reply.mood);
      this.onReply?.(npc, reply);
    } catch {
      setClass(this.typing, 'hidden', true);
      this.addMessage('npc', '...(static on the line)', null);
    } finally {
      this.setBusy(false);
      this.input.focus();
    }
  }

  private addMessage(who: 'player' | 'npc', text: string, reply: NpcReply | null = null): void {
    const body = h('div', { class: 'chat-text', text });
    const msg = h('div', { class: `chat-msg ${who}` }, body);
    if (reply) {
      const meta = h('div', { class: 'chat-meta' });
      const b = tierBadge(reply.source);
      meta.append(h('span', { class: `radio-badge ${b.cls}`, title: b.title, text: b.label }));
      const action = ACTION_LABEL[reply.action];
      if (action) meta.append(h('span', { class: 'chat-action', text: action }));
      msg.append(meta);
    }
    this.log.insertBefore(msg, this.typing);
    this.scroll();
  }

  private setMood(mood: NpcReply['mood']): void {
    this.mood.className = `mood mood-${mood}`;
    this.mood.textContent = MOOD_LABEL[mood];
  }

  private setBusy(busy: boolean): void {
    this.waiting = busy;
    this.sendBtn.disabled = busy;
    this.input.disabled = busy;
    for (const b of this.quick.querySelectorAll('button')) (b as HTMLButtonElement).disabled = busy;
  }

  private scroll(): void {
    this.log.scrollTop = this.log.scrollHeight;
  }
}
