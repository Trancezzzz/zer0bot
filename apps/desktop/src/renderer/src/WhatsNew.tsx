import changelog from '../../../../../CHANGELOG.md?raw';
import { Dialog } from './Dialog';
import { Markdown } from './Markdown';

/** Help → What's New: the bundled CHANGELOG.md, newest first. */
export function WhatsNew({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="What’s new" onClose={onClose}>
      <div className="markdown z-scroll max-h-[60vh] overflow-y-auto pr-1 text-sm leading-relaxed">
        <Markdown text={changelog.replace(/^# .*\r?\n+/, '')} />
      </div>
    </Dialog>
  );
}

/** One version's section of the changelog, or null. Shown after updating to that version. */
export function notesFor(version: string, text: string = changelog): string | null {
  const section = text.split(/^## /m).find((p) => p.split(/\r?\n/)[0]!.trim() === version);
  return section ? section.split(/\r?\n/).slice(1).join('\n').trim() || null : null;
}
