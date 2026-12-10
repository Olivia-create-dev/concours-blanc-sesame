"use client";

import { startTransition, useActionState, useState, useTransition } from "react";
import { ajouterEleve, modifierEleve, retirerEleve } from "@/app/actions/equipe";

type Eleve = { id: number; prenom: string; nom: string; email: string; session: string; aCompose: boolean };

// Liste des participants du concours : chaque ligne peut être corrigée ou retirée
export default function Participants({ concoursId, eleves, verrouille }: { concoursId: number; eleves: Eleve[]; verrouille: boolean }) {
  return (
    <table className="w-full text-sm">
      <thead className="bg-slate-50 text-left text-slate-500">
        <tr>
          <th className="p-3">Prénom</th>
          <th className="p-3">Nom</th>
          <th className="p-3">Email</th>
          <th className="p-3">Session</th>
          <th className="p-3">Actions</th>
        </tr>
      </thead>
      <tbody>
        {eleves.map((e) => <Ligne key={e.id} concoursId={concoursId} eleve={e} verrouille={verrouille} />)}
      </tbody>
    </table>
  );
}

// Une ligne : affichage, mode modification, ou confirmation du retrait
function Ligne({ concoursId, eleve, verrouille }: { concoursId: number; eleve: Eleve; verrouille: boolean }) {
  const [mode, setMode] = useState<"lecture" | "modifier" | "retirer">("lecture");
  const [etat, enregistrer, enregistrement] = useActionState(modifierEleve, undefined);
  const [retrait, demarrerRetrait] = useTransition();
  const [erreurRetrait, setErreurRetrait] = useState<string | null>(null);
  const [nouveauCode, setNouveauCode] = useState<string | null>(null);
  const champ = "w-full rounded border border-slate-300 px-2 py-1";
  const formulaire = `modif-${eleve.id}`;

  function retirer() {
    const donnees = new FormData();
    donnees.set("concoursId", String(concoursId));
    donnees.set("eleveId", String(eleve.id));
    demarrerRetrait(async () => {
      setErreurRetrait((await retirerEleve(donnees)).erreur ?? null);
      setMode("lecture");
    });
  }

  // Code perdu : un nouveau code remplace l'ancien, affiché ici une seule fois
  function redonnerCode() {
    const donnees = new FormData();
    donnees.set("concoursId", String(concoursId));
    donnees.set("prenom", eleve.prenom);
    donnees.set("nom", eleve.nom);
    donnees.set("email", eleve.email);
    demarrerRetrait(async () => {
      const res = await ajouterEleve(undefined, donnees);
      setNouveauCode(res?.code ?? null);
      setErreurRetrait(res?.ok ? null : res?.message ?? null);
    });
  }

  if (mode === "modifier") {
    return (
      <tr className="border-t border-slate-100 bg-slate-50 align-top">
        <td className="p-2"><input form={formulaire} name="prenom" defaultValue={eleve.prenom} className={champ} /></td>
        <td className="p-2"><input form={formulaire} name="nom" defaultValue={eleve.nom} className={champ} /></td>
        <td className="p-2"><input form={formulaire} name="email" type="email" defaultValue={eleve.email} className={champ} /></td>
        <td className="p-2 capitalize">{eleve.session}</td>
        <td className="space-y-1 p-2">
          <form id={formulaire} onSubmit={(ev) => {
            ev.preventDefault();
            const donnees = new FormData(ev.currentTarget);
            startTransition(() => enregistrer(donnees));
          }} className="flex gap-2">
            <input type="hidden" name="concoursId" value={concoursId} />
            <input type="hidden" name="eleveId" value={eleve.id} />
            <button type="submit" disabled={enregistrement} className="rounded bg-slate-900 px-2 py-1 text-white disabled:opacity-60">
              {enregistrement ? "…" : "Enregistrer"}
            </button>
            <button type="button" onClick={() => setMode("lecture")} className="rounded border px-2 py-1">Fermer</button>
          </form>
          {etat?.message && <p className={etat.ok ? "text-green-700" : "text-red-600"}>{etat.message}</p>}
        </td>
      </tr>
    );
  }

  return (
    <tr className="border-t border-slate-100 align-top">
      <td className="p-3">{eleve.prenom}</td>
      <td className="p-3">{eleve.nom}</td>
      <td className="p-3">{eleve.email}</td>
      <td className="p-3 capitalize">{eleve.session}</td>
      <td className="space-y-1 p-3">
        {verrouille ? (
          <span className="text-slate-400">Verrouillé</span>
        ) : retrait ? (
          <span>Un instant…</span>
        ) : mode === "retirer" ? (
          <span className="inline-flex flex-wrap items-center gap-2 rounded bg-amber-50 px-2 py-1">
            Retirer {eleve.prenom} {eleve.nom} de ce concours ?
            <button type="button" onClick={retirer} className="rounded bg-red-700 px-2 py-1 text-white">Oui</button>
            <button type="button" onClick={() => setMode("lecture")} className="rounded border px-2 py-1">Annuler</button>
          </span>
        ) : (
          <span className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setMode("modifier")} className="rounded border border-slate-300 px-2 py-1 hover:bg-slate-50">Modifier</button>
            <button type="button" onClick={redonnerCode} className="rounded border border-slate-300 px-2 py-1 hover:bg-slate-50">Nouveau code</button>
            {eleve.aCompose ? (
              <span className="px-1 py-1 text-xs text-slate-500">A composé : ne peut plus être retiré</span>
            ) : (
              <button type="button" onClick={() => setMode("retirer")} className="rounded border border-red-300 px-2 py-1 text-red-700 hover:bg-red-50">Retirer</button>
            )}
          </span>
        )}
        {erreurRetrait && <p role="alert" className="text-red-600">{erreurRetrait}</p>}
        {nouveauCode && (
          <p className="text-xs">
            Nouveau code : <span className="font-mono font-semibold">{nouveauCode}</span>
            <button type="button" onClick={() => navigator.clipboard.writeText(nouveauCode)} className="ml-2 rounded border bg-white px-2 py-0.5">Copier</button>
          </p>
        )}
      </td>
    </tr>
  );
}
