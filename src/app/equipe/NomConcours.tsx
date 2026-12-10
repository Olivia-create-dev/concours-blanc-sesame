"use client";

import { startTransition, useActionState, useEffect, useState } from "react";
import Link from "next/link";
import { Pencil } from "lucide-react";
import { renommerConcours } from "@/app/actions/concours";

// Nom du concours dans la liste, avec un bouton « Renommer » bien visible qui ouvre un champ sur place
export default function NomConcours({ concoursId, nom, modifiable }: { concoursId: number; nom: string; modifiable: boolean }) {
  const [edition, setEdition] = useState(false);
  const [etat, action, enCours] = useActionState(renommerConcours, undefined);

  // Le formulaire se referme dès que le nouveau nom est enregistré
  useEffect(() => {
    if (etat?.ok) startTransition(() => setEdition(false));
  }, [etat]);

  if (!edition) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <Link href={`/equipe/concours/${concoursId}`} className="font-semibold underline-offset-4 hover:underline">{nom}</Link>
        {modifiable && (
          <button type="button" onClick={() => setEdition(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-sm font-medium text-slate-700 hover:border-slate-900 hover:bg-slate-50">
            <Pencil className="size-3.5" />Renommer
          </button>
        )}
      </div>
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
      <input name="nom" defaultValue={nom} autoFocus className="w-80 rounded-lg border border-slate-300 px-2 py-1 font-semibold" />
      <button type="submit" disabled={enCours} className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm text-white disabled:opacity-60">
        {enCours ? "…" : "Enregistrer"}
      </button>
      <button type="button" onClick={() => setEdition(false)} className="rounded-lg border px-3 py-1.5 text-sm">Annuler</button>
      {etat?.erreur && <span role="alert" className="text-sm text-red-600">{etat.erreur}</span>}
    </form>
  );
}
