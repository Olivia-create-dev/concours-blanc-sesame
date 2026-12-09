"use client";

import { useFormStatus } from "react-dom";

// Bouton du formulaire « Nouveau concours » : désactivé pendant la création, pour éviter les doublons
export default function BoutonNouveauConcours() {
  const { pending } = useFormStatus();

  return (
    <button type="submit" disabled={pending}
      className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-slate-700 active:scale-95 disabled:cursor-wait disabled:opacity-60">
      {pending ? "Création…" : "Nouveau concours"}
    </button>
  );
}
