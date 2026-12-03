import Link from 'next/link';

export default function SectionHeading({ eyebrow, title, actionHref, actionLabel }: {
  eyebrow?: string;
  title: string;
  actionHref?: string;
  actionLabel?: string;
}) {
  return (
    <div className="mb-8 flex items-end justify-between">
      <div>
        {eyebrow && <p className="micro-label">{eyebrow}</p>}
        <h2 className="mt-2 font-serif text-3xl font-semibold tracking-tight text-neutral-900 sm:text-4xl">{title}</h2>
      </div>
      {actionHref && (
        <Link href={actionHref} className="text-sm font-medium text-neutral-600 underline-offset-4 hover:text-neutral-900 hover:underline">
          {actionLabel || 'View all'}
        </Link>
      )}
    </div>
  );
}
