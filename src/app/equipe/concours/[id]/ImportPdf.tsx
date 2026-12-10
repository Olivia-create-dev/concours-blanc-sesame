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

  const bouton = "flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 hover:border-slate-900 hover:bg-slate-900 hover:text-white disabled:cursor-wait disabled:opacity-60";

  return (
    <form ref={formulaire} action={action} className="flex w-full flex-col gap-2">
      <input type="hidden" name="epreuveId" value={epreuveId} />
      <input ref={champFichier} type="file" name="fichier" accept="application/pdf" className="hidden"
        onChange={() => formulaire.current?.requestSubmit()} />

      {aConfirmer ? (
        <div className="space-y-2 rounded-lg bg-amber-50 p-2 text-sm">
          <p>{confirmation}</p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className={bouton} onClick={() => { setAConfirmer(false); champFichier.current?.click(); }}>Oui</button>
            <button type="button" className="h-9 rounded-lg border border-slate-300 bg-white text-sm font-medium hover:border-slate-900" onClick={() => setAConfirmer(false)}>Annuler</button>
          </div>
        </div>
      ) : (
        <button type="button" disabled={enCours} className={bouton}
          onClick={() => (confirmation ? setAConfirmer(true) : champFichier.current?.click())}>
          {enCours ? "Lecture par l'IA…" : libelle}
        </button>
      )}
      {etat?.erreur && <p className="text-red-600">{etat.erreur}</p>}
    </form>
  );
}
