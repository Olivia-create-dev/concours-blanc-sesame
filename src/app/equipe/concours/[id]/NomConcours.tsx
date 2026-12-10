"use client";

import { startTransition, useActionState, useEffect, useState } from "react";
import { renommerConcours } from "@/app/actions/concours";

// Titre du concours, avec un crayon pour le renommer sur place
export default function NomConcours({ concoursId, nom, modifiable }: { concoursId: number; nom: string; modifiable: boolean }) {
  const [edition, setEdition] = useState(false);
  const [etat, action, enCours] = useActionState(renommerConcours, undefined);

  // Le formulaire se referme dès que le nouveau nom est enregistré
  useEffect(() => {
    if (etat?.ok) startTransition(() => setEdition(false));
  }, [etat]);

  if (!edition) {
    return (
      <h1 className="flex items-center gap-2 text-2xl font-bold">
        {nom}
        {modifiable && (
          <button type="button" onClick={() => setEdition(true)} title="Renommer le concours"
            className="rounded px-1 text-base text-slate-400 transition hover:bg-slate-200 hover:text-slate-700">✏️</button>
        )}
      </h1>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const donnees = new FormData(e.currentTarget);
        startTransition(() => action(donnees));
      }}
      className="flex flex-wrap items-center gap-2"
    >
      <input type="hidden" name="concoursId" value={concoursId} />
      <input name="nom" defaultValue={nom} autoFocus className="w-96 rounded border border-slate-300 px-2 py-1 text-xl font-bold" />
      <button type="submit" disabled={enCours} className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm text-white disabled:opacity-60">
        {enCours ? "…" : "Enregistrer"}
      </button>
      <button type="button" onClick={() => setEdition(false)} className="rounded-lg border px-3 py-1.5 text-sm">Annuler</button>
      {etat?.erreur && <span role="alert" className="text-sm text-red-600">{etat.erreur}</span>}
    </form>
  );
}
