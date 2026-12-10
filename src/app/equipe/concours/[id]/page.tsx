import Link from "next/link";
import { redirect } from "next/navigation";
import pool from "@/lib/db";
import { getSession } from "@/lib/session";
import { classementDuConcours } from "@/lib/resultats";
import { formatHeure, formatJour, heureServeur } from "@/lib/epreuves";
import FilAriane from "../../FilAriane";
import FormHoraire from "./FormHoraire";
import ImportPdf from "./ImportPdf";
import BoutonRattrapage from "./BoutonRattrapage";
import RattrapageGroupe from "./RattrapageGroupe";

// Laisse le temps à l'IA de lire un PDF (en secondes)
export const maxDuration = 120;

type Session = "principale" | "rattrapage";

// Valeur d'un champ date et heure, à l'heure de Paris (ex. 2026-12-09T15:00)
function versChamp(d: Date) {
  return d.toLocaleString("sv-SE", { timeZone: "Europe/Paris" }).replace(" ", "T").slice(0, 16);
}

const rangTexte = (r: number) => (r === 1 ? "1er" : `${r}e`);

// Libellés lisibles des actions du journal
const ACTIONS: Record<string, string> = {
  creation_concours: "Création du concours",
  modification_horaire: "Horaire modifié",
  validation_sujet: "Sujet validé",
  rejet_import: "Import rejeté",
  modification_question: "Question modifiée",
  validation_corrige: "Corrigé validé",
  reponse_tranchee: "Réponse tranchée (écart IA)",
  inscription_rattrapage: "Inscription au rattrapage",
  modification_reponse: "Bonne réponse modifiée",
};

// Valeur du journal affichée simplement : date à l'heure de Paris, ou texte des champs modifiés
function lisible(valeur: string | null) {
  if (!valeur) return "";
  if (/^\d{4}-\d{2}-\d{2}T/.test(valeur)) return `${formatJour(new Date(valeur))}, ${formatHeure(new Date(valeur))}`;
  try {
    return Object.values(JSON.parse(valeur) as Record<string, string>).join(" | ");
  } catch {
    return valeur;
  }
}

// Tableau de bord d'un concours : horaires, suivi des copies, notes et classement
export default async function TableauDeBord({ params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) redirect("/connexion");

  const concoursId = Number((await params).id);
  const concours = (await pool.query("SELECT id, nom, statut FROM concours WHERE id = $1", [concoursId])).rows[0];
  if (!concours) redirect("/equipe");

  // Épreuves, créneaux et nombre de copies rendues par créneau
  const creneaux = (await pool.query(
    `SELECT e.id AS epreuve_id, m.nom AS matiere, e.duree_min, cr.id AS creneau_id, cr.session, cr.debut,
            (SELECT COUNT(*) FROM copies cp WHERE cp.creneau_id = cr.id) AS nb_copies,
            (SELECT COUNT(*) FROM copies cp WHERE cp.creneau_id = cr.id AND cp.rendue_le IS NOT NULL) AS nb_rendues,
            (SELECT COUNT(*) FROM inscriptions i WHERE i.concours_id = e.concours_id AND i.session = cr.session) AS nb_inscrits
     FROM epreuves e
     JOIN matieres m ON m.id = e.matiere_id
     JOIN creneaux cr ON cr.epreuve_id = e.id
     WHERE e.concours_id = $1
     ORDER BY m.ordre, cr.session`,
    [concoursId]
  )).rows;

  // Préparation des épreuves : questions, fichiers validés et imports en attente
  const preparation = (await pool.query(
    `SELECT e.id, m.nom AS matiere, e.nb_questions,
            (SELECT COUNT(*) FROM questions q WHERE q.epreuve_id = e.id) AS nb_validees,
            (SELECT COUNT(*) FROM questions q WHERE q.epreuve_id = e.id AND q.bonne_reponse IS NOT NULL) AS nb_corrigees,
            (SELECT COUNT(*) FROM copies cp WHERE cp.epreuve_id = e.id) AS nb_copies,
            (SELECT i.fichier_nom FROM imports_ia i WHERE i.epreuve_id = e.id AND i.type = 'sujet' AND i.statut = 'valide'
             ORDER BY i.id DESC LIMIT 1) AS fichier_sujet,
            (SELECT i.fichier_nom FROM imports_ia i WHERE i.epreuve_id = e.id AND i.type = 'corrige' AND i.statut = 'valide'
             ORDER BY i.id DESC LIMIT 1) AS fichier_corrige,
            (SELECT i.id FROM imports_ia i WHERE i.epreuve_id = e.id AND i.statut = 'a_valider'
             ORDER BY i.id DESC LIMIT 1) AS import_attente
     FROM epreuves e JOIN matieres m ON m.id = e.matiere_id
     WHERE e.concours_id = $1 ORDER BY m.ordre`,
    [concoursId]
  )).rows;

  // Journal : les 20 dernières actions de l'équipe sur ce concours
  const journal = (await pool.query(
    `SELECT j.date, j.action, j.cible, j.valeur_avant, j.valeur_apres, u.prenom, u.nom
     FROM journal j LEFT JOIN users u ON u.id = j.user_id
     WHERE j.concours_id = $1 ORDER BY j.date DESC LIMIT 20`,
    [concoursId]
  )).rows;

  const eleves = (await pool.query(
    `SELECT u.id, u.prenom, u.nom, i.session FROM inscriptions i JOIN users u ON u.id = i.eleve_id
     WHERE i.concours_id = $1 ORDER BY u.nom, u.prenom`,
    [concoursId]
  )).rows as { id: number; prenom: string; nom: string; session: Session }[];

  const { matieres, notes, parEcole, nbClasses } = await classementDuConcours(concoursId);
  const ecoles = [...parEcole.values()];
  const maintenant = heureServeur();

  // Heure de fin de chaque épreuve, par session
  const finParEpreuve = new Map<string, number>();
  const epreuveParMatiere = new Map<string, number>();
  for (const c of creneaux) {
    finParEpreuve.set(`${c.matiere}|${c.session}`, new Date(c.debut).getTime() + c.duree_min * 60_000);
    epreuveParMatiere.set(c.matiere, c.epreuve_id);
  }

  // Élève non classé : épreuves terminées sans copie (absences) et épreuves encore à venir
  const situation = eleves.map((el) => {
    const manquantes = matieres.filter((m) => !notes.get(el.id)?.has(m.id));
    const absences = manquantes.filter((m) => (finParEpreuve.get(`${m.nom}|${el.session}`) ?? 0) < maintenant);
    return { ...el, manquantes, absences };
  });
  const enAlerte = situation.filter((s) => s.absences.length > 0);

  // Ordre d'affichage : classés selon la première école, puis non classés
  const premiere = ecoles[0];
  const tries = [...situation].sort(
    (a, b) => (premiere?.rangs.get(a.id) ?? 999) - (premiere?.rangs.get(b.id) ?? 999)
  );

  return (
    <main className="min-h-screen bg-slate-100 p-6 text-slate-900">
      <div className="mx-auto max-w-6xl space-y-6">
        <header>
          <FilAriane etapes={[{ libelle: "Concours", href: "/equipe" }, { libelle: concours.nom }]} />
          <h1 className="text-2xl font-bold">{concours.nom}</h1>
          <p className="text-sm text-slate-500">{eleves.length} élèves inscrits, {nbClasses} classés à ce jour</p>
        </header>

        {/* Alerte : élèves absents à une épreuve déjà terminée */}
        {enAlerte.length > 0 && (
          <section className="rounded-xl border border-amber-300 bg-amber-50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">⚠️ {enAlerte.length} élève{enAlerte.length > 1 ? "s" : ""} non classé{enAlerte.length > 1 ? "s" : ""} pour absence</h2>
              {enAlerte.some((s) => s.session === "principale") && (
                <RattrapageGroupe concoursId={concoursId}
                  eleveIds={enAlerte.filter((s) => s.session === "principale").map((s) => s.id)} />
              )}
            </div>
            <ul className="mt-2 list-inside list-disc text-sm">
              {enAlerte.map((s) => (
                <li key={s.id}>
                  {s.prenom} {s.nom} (session {s.session}) : {s.absences.map((m) => m.nom).join(", ")}
                  {s.session === "principale" && (
                    <span className="ml-2"><BoutonRattrapage concoursId={concoursId} eleveId={s.id} /></span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="overflow-hidden rounded-xl bg-white shadow">
          <h2 className="p-4 text-lg font-semibold">Préparation des épreuves (PDF lus par l&apos;IA)</h2>
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-slate-500">
              <tr>
                <th className="p-3">Épreuve</th>
                <th className="p-3">Questions</th>
                <th className="p-3">Sujet PDF</th>
                <th className="p-3">Corrigé PDF</th>
                <th className="p-3">Actions</th>
              </tr>
            </thead>
            <tbody>
              {preparation.map((p) => {
                const aUnSujet = Number(p.nb_validees) > 0;
                const aUnCorrige = aUnSujet && Number(p.nb_corrigees) === Number(p.nb_validees);
                return (
                  <tr key={p.id} className="border-t border-slate-100 align-top">
                    <td className="p-3 font-medium">{p.matiere}</td>
                    <td className="p-3">
                      {p.nb_validees} / {p.nb_questions} {Number(p.nb_validees) === Number(p.nb_questions) && "✅"}
                    </td>
                    <td className="p-3">
                      {aUnSujet ? `✅ ${p.fichier_sujet ?? "Données de démo"}` : <span className="text-slate-400">⬜ Aucun sujet</span>}
                    </td>
                    <td className="p-3">
                      {aUnCorrige ? `✅ ${p.fichier_corrige ?? "Données de démo"}` : <span className="text-slate-400">⬜ Aucun corrigé</span>}
                    </td>
                    <td className="space-y-2 p-3">
                      {p.import_attente ? (
                        <Link href={`/equipe/concours/${concoursId}/import/${p.import_attente}`} className="font-medium text-red-700 underline">
                          Import en attente de validation
                        </Link>
                      ) : Number(p.nb_copies) > 0 ? (
                        <span className="text-slate-500">Verrouillé (copies rendues)</span>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          <ImportPdf type="sujet" epreuveId={p.id}
                            libelle={aUnSujet ? "Remplacer le sujet" : "Importer le sujet"}
                            confirmation={aUnCorrige ? "Le corrigé actuel sera effacé. Remplacer le sujet ?" : aUnSujet ? "Remplacer le sujet ?" : undefined} />
                          {aUnSujet && (
                            <ImportPdf type="corrige" epreuveId={p.id}
                              libelle={aUnCorrige ? "Remplacer le corrigé" : "Importer le corrigé"}
                              confirmation={aUnCorrige ? "Remplacer le corrigé actuel ?" : undefined} />
                          )}
                          {aUnSujet && (
                            <Link href={`/equipe/concours/${concoursId}/epreuve/${p.id}/questions`}
                              className="rounded border border-slate-300 px-3 py-1 transition hover:bg-slate-50 active:scale-95">
                              Modifier les questions
                            </Link>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>

        <section className="overflow-hidden rounded-xl bg-white shadow">
          <h2 className="p-4 text-lg font-semibold">Épreuves et horaires</h2>
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-slate-500">
              <tr>
                <th className="p-3">Épreuve</th>
                <th className="p-3">Session</th>
                <th className="p-3">Début (heure de Paris)</th>
                <th className="p-3">Copies rendues</th>
              </tr>
            </thead>
            <tbody>
              {creneaux.map((c) => (
                <tr key={c.creneau_id} className="border-t border-slate-100">
                  <td className="p-3 font-medium">{c.matiere} ({c.duree_min} min)</td>
                  <td className="p-3">{c.session}</td>
                  <td className="p-3">
                    <FormHoraire creneauId={c.creneau_id} valeur={versChamp(new Date(c.debut))} verrouille={Number(c.nb_copies) > 0} />
                  </td>
                  <td className="p-3">{c.nb_rendues} / {c.nb_inscrits}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="overflow-x-auto rounded-xl bg-white shadow">
          <h2 className="p-4 text-lg font-semibold">Notes sur 20 et classement provisoire</h2>
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-slate-500">
              <tr>
                <th className="p-3">Élève</th>
                <th className="p-3">Session</th>
                {matieres.map((m) => <th key={m.id} className="p-3 text-right">{m.nom}</th>)}
                {ecoles.map((e) => <th key={e.nom} className="p-3 text-right">{e.nom}</th>)}
              </tr>
            </thead>
            <tbody>
              {tries.map((s) => (
                <tr key={s.id} className="border-t border-slate-100">
                  <td className="p-3 font-medium">{s.prenom} {s.nom}</td>
                  {/* Session de l'élève ; un élève absent à une épreuve terminée peut être inscrit au rattrapage */}
                  <td className="whitespace-nowrap p-3">
                    {s.session === "rattrapage" ? (
                      <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">Rattrapage</span>
                    ) : (
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600">Principale</span>
                    )}
                    {s.session === "principale" && s.absences.length > 0 && (
                      <div className="mt-1"><BoutonRattrapage concoursId={concoursId} eleveId={s.id} /></div>
                    )}
                  </td>
                  {matieres.map((m) => {
                    const note = notes.get(s.id)?.get(m.id);
                    return (
                      <td key={m.id} className="p-3 text-right font-mono">
                        {note != null ? note.toFixed(2) : s.absences.some((a) => a.id === m.id) ? <span className="text-amber-600">absent</span> : "–"}
                      </td>
                    );
                  })}
                  {ecoles.map((e) => (
                    <td key={e.nom} className="p-3 text-right">
                      {e.moyennes.has(s.id)
                        ? <><span className="font-mono">{e.moyennes.get(s.id)!.toFixed(2)}</span> <span className="text-slate-500">({rangTexte(e.rangs.get(s.id)!)})</span></>
                        : <span className="text-slate-400">non classé</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="overflow-x-auto rounded-xl bg-white shadow">
          <h2 className="p-4 text-lg font-semibold">Journal des modifications</h2>
          {journal.length === 0 ? (
            <p className="px-4 pb-4 text-sm text-slate-500">Aucune action enregistrée pour ce concours.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-slate-500">
                <tr>
                  <th className="p-3">Date</th>
                  <th className="p-3">Par</th>
                  <th className="p-3">Action</th>
                  <th className="p-3">Sur</th>
                  <th className="p-3">Avant</th>
                  <th className="p-3">Après</th>
                </tr>
              </thead>
              <tbody>
                {journal.map((j, i) => (
                  <tr key={i} className="border-t border-slate-100 align-top">
                    <td className="whitespace-nowrap p-3">{formatJour(new Date(j.date))}, {formatHeure(new Date(j.date))}</td>
                    <td className="p-3">{j.prenom} {j.nom}</td>
                    <td className="p-3">{ACTIONS[j.action] ?? j.action}</td>
                    <td className="p-3">{j.cible}</td>
                    <td className="max-w-xs break-words p-3 text-slate-500">{lisible(j.valeur_avant)}</td>
                    <td className="max-w-xs break-words p-3">{lisible(j.valeur_apres)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>
    </main>
  );
}
