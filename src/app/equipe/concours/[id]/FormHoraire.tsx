"use client";

import { useActionState } from "react";
import { modifierCreneau } from "@/app/actions/equipe";

// Champ date et heure d'un créneau, avec son bouton d'enregistrement
export default function FormHoraire({ creneauId, valeur, libelle, verrouille }: {
  creneauId: number;
  valeur: string;
  libelle: string; // date lisible en français, affichée quand le créneau est verrouillé
  verrouille: boolean;
}) {
  const [etat, action, enCours] = useActionState(modifierCreneau, undefined);

  if (verrouille) return <span className="text-slate-500">{libelle} (verrouillé)</span>;

  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="creneauId" value={creneauId} />
      <input type="datetime-local" name="debut" defaultValue={valeur} required
        className="rounded border border-slate-300 px-2 py-1" />
      <button type="submit" disabled={enCours} className="rounded bg-slate-900 px-3 py-1 text-white disabled:opacity-50">
        Enregistrer
      </button>
      {etat?.message && <span className={etat.ok ? "text-green-700" : "text-red-600"}>{etat.message}</span>}
    </form>
  );
}
