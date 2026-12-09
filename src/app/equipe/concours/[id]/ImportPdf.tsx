"use client";

import { useActionState, useRef, useState } from "react";
import { importerCorrige, importerSujet } from "@/app/actions/import";

// Un seul bouton : il ouvre l'explorateur de fichiers, puis l'import démarre dès que le PDF est choisi
export default function ImportPdf({ type, epreuveId, libelle, confirmation }: {
  type: "sujet" | "corrige";
  epreuveId: number;
  libelle: string;
  confirmation?: string; // question posée avant de remplacer un fichier existant
}) {
  const [etat, action, enCours] = useActionState(type === "corrige" ? importerCorrige : importerSujet, undefined);
  const [aConfirmer, setAConfirmer] = useState(false);
  const formulaire = useRef<HTMLFormElement>(null);
  const champFichier = useRef<HTMLInputElement>(null);

  const bouton = "rounded bg-slate-900 px-3 py-1 text-white transition hover:bg-slate-700 active:scale-95 disabled:cursor-wait disabled:opacity-60";

  return (
    <form ref={formulaire} action={action} className="inline-flex flex-wrap items-center gap-2">
      <input type="hidden" name="epreuveId" value={epreuveId} />
      <input ref={champFichier} type="file" name="fichier" accept="application/pdf" className="hidden"
        onChange={() => formulaire.current?.requestSubmit()} />

      {aConfirmer ? (
        <span className="inline-flex items-center gap-2 rounded bg-amber-50 px-2 py-1">
          {confirmation}
          <button type="button" className={bouton} onClick={() => { setAConfirmer(false); champFichier.current?.click(); }}>Oui</button>
          <button type="button" className="rounded border px-2 py-1" onClick={() => setAConfirmer(false)}>Annuler</button>
        </span>
      ) : (
        <button type="button" disabled={enCours} className={bouton}
          onClick={() => (confirmation ? setAConfirmer(true) : champFichier.current?.click())}>
          {enCours ? "Lecture par l'IA…" : libelle}
        </button>
      )}
      {etat?.erreur && <span className="text-red-600">{etat.erreur}</span>}
    </form>
  );
}
