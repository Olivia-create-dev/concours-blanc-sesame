import Link from "next/link";

type Etape = { libelle: string; href?: string };

// Fil d'Ariane des pages équipe : chaque niveau, sauf la page actuelle, est cliquable
export default function FilAriane({ etapes }: { etapes: Etape[] }) {
  return (
    <nav aria-label="Fil d'Ariane" className="flex flex-wrap items-center gap-2 text-sm">
      {etapes.map((e, i) => (
        <span key={e.libelle} className="flex items-center gap-2">
          {i > 0 && <span className="text-slate-400">›</span>}
          {e.href ? (
            <Link href={e.href} className="rounded px-1 font-medium text-slate-700 hover:bg-slate-200 hover:text-slate-900">
              {e.libelle}
            </Link>
          ) : (
            <span className="font-semibold text-slate-900">{e.libelle}</span>
          )}
        </span>
      ))}
    </nav>
  );
}
