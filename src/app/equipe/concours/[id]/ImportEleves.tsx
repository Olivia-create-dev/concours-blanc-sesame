"use client";

import { Check, Copy } from "lucide-react";
import { useRef, useState, useTransition } from "react";
import { inscrireEleves, lireListeEleves, type LigneListe, type ResultatInscription } from "@/app/actions/equipe";

// Import d'une liste d'élèves en PDF : lecture par le code, relecture par l'équipe, puis inscription
export default function ImportEleves({ concoursId }: { concoursId: number }) {
  const [lignes, setLignes] = useState<LigneListe[] | null>(null);
  const [resultats, setResultats] = useState<ResultatInscription[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  const [copie, setCopie] = useState(false);
  const champFichier = useRef<HTMLInputElement>(null);
  const champ = "w-full rounded border border-slate-300 px-2 py-1";

  function lire(fichier: File) {
    const donnees = new FormData();
    donnees.set("fichier", fichier);
    demarrer(async () => {
      const res = await lireListeEleves(donnees);
      setErreur(res.erreur ?? null);
      setLignes(res.lignes ?? null);
      setResultats(null);
    });
  }

  function modifier(i: number, champModifie: "prenom" | "nom" | "email", valeur: string) {
    setLignes((ls) => ls!.map((l, j) => (j === i ? { ...l, [champModifie]: valeur, erreur: undefined } : l)));
  }

  function inscrire() {
    demarrer(async () => {
      const res = await inscrireEleves(concoursId, lignes!.map(({ prenom, nom, email }) => ({ prenom, nom, email })));
      setErreur(res.erreur ?? null);
      if (res.resultats) {
        setResultats(res.resultats);
        setCopie(false);
        setLignes(null);
      }
    });
  }

  // Copie une ligne par nouvel élève (prénom nom, email, code), prête à coller dans un tableur ou un email
  async function copierCodes() {
    const texte = resultats!.filter((r) => r.code).map((r) => `${r.prenom} ${r.nom}\t${r.email}\t${r.code}`).join("\n");
    await navigator.clipboard.writeText(texte);
    setCopie(true);
  }

  return (
    <div className="space-y-3 text-sm">
      <input ref={champFichier} type="file" accept="application/pdf" className="hidden"
        onChange={(e) => { if (e.target.files?.[0]) lire(e.target.files[0]); e.target.value = ""; }} />
      <button type="button" disabled={enCours} onClick={() => champFichier.current?.click()}
        className="rounded-lg bg-slate-900 px-4 py-1.5 font-medium text-white transition hover:bg-slate-700 active:scale-95 disabled:cursor-wait disabled:opacity-60">
        {enCours ? "Traitement…" : "Importer une liste (PDF)"}
      </button>
      <p className="text-xs text-slate-500">Une ligne par élève : prénom, nom, puis email.</p>
      {erreur && <p role="alert" className="text-red-600">{erreur}</p>}

      {/* Relecture : rien n'est enregistré avant de cliquer sur « Inscrire » */}
      {lignes && (
        <div className="space-y-2 rounded-lg border border-slate-200 p-3">
          <p className="font-medium">{lignes.length} élèves lus dans le PDF. Vérifiez et corrigez avant d&apos;inscrire.</p>
          <table className="w-full">
            <thead className="text-left text-slate-500">
              <tr><th className="p-1">Prénom</th><th className="p-1">Nom</th><th className="p-1">Email</th><th className="p-1"></th></tr>
            </thead>
            <tbody>
              {lignes.map((l, i) => (
                <tr key={i} className={l.erreur ? "bg-red-50" : ""}>
                  <td className="p-1"><input value={l.prenom} onChange={(e) => modifier(i, "prenom", e.target.value)} className={champ} /></td>
                  <td className="p-1"><input value={l.nom} onChange={(e) => modifier(i, "nom", e.target.value)} className={champ} /></td>
                  <td className="p-1">
                    <input value={l.email} onChange={(e) => modifier(i, "email", e.target.value)} className={champ} />
                    {l.erreur && <span className="text-xs text-red-600">{l.erreur}</span>}
                  </td>
                  <td className="p-1">
                    <button type="button" onClick={() => setLignes(lignes.filter((_, j) => j !== i))}
                      className="rounded border border-red-300 px-2 py-1 text-red-700">Enlever</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex gap-2">
            <button type="button" onClick={inscrire} disabled={enCours || lignes.length === 0}
              className="rounded-lg bg-green-700 px-4 py-1.5 font-medium text-white hover:bg-green-600 disabled:opacity-60">
              Inscrire ces {lignes.length} élèves
            </button>
            <button type="button" onClick={() => setLignes(null)} className="rounded-lg border px-4 py-1.5">Annuler</button>
          </div>
        </div>
      )}

      {/* Codes des nouveaux élèves : affichés une seule fois, à transmettre */}
      {resultats && (
        <div className="space-y-2 rounded-lg border border-green-300 bg-green-50 p-3">
          <p className="font-medium">Inscription terminée. Copiez les codes avant de quitter la page : ils ne seront plus affichés ensuite.</p>
          {resultats.some((r) => r.code) && (
            <button type="button" onClick={copierCodes}
              className="rounded-lg bg-slate-900 px-4 py-1.5 font-medium text-white transition hover:bg-slate-700 active:scale-95">
              {copie ? <><Check className="mr-1 inline size-4" />Copié</> : <><Copy className="mr-1 inline size-4" />Copier les codes</>}
            </button>
          )}
          <table className="w-full">
            <thead className="text-left text-slate-500">
              <tr><th className="p-1">Élève</th><th className="p-1">Email</th><th className="p-1">Résultat</th><th className="p-1">Code d&apos;accès</th></tr>
            </thead>
            <tbody>
              {resultats.map((r) => (
                <tr key={r.email}>
                  <td className="p-1">{r.prenom} {r.nom}</td>
                  <td className="p-1">{r.email}</td>
                  <td className="p-1">{r.statut}</td>
                  <td className="p-1 font-mono">{r.code ?? "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
