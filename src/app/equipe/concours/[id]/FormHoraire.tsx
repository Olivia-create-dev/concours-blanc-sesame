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
    <form action={action} className="space-y-1">
      {/* Champ et bouton de largeur fixe : les boutons « Enregistrer » restent alignés d'une ligne à l'autre */}
      <div className="flex items-center gap-2">
      <input type="hidden" name="creneauId" value={creneauId} />
      <input type="datetime-local" name="debut" defaultValue={valeur} required
        className="h-9 w-56 rounded-lg border border-slate-300 px-2 hover:border-slate-500" />
      <button type="submit" disabled={enCours}
        className="h-9 w-32 flex-none rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-900 hover:border-slate-900 hover:bg-slate-900 hover:text-white disabled:opacity-50">
        {enCours ? "…" : "Enregistrer"}
      </button>
      </div>
      {etat?.message && <p className={etat.ok ? "text-green-700" : "text-red-600"}>{etat.message}</p>}
    </form>
  );
}
