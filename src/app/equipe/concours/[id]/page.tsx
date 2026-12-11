import { Circle, CircleCheck, ClipboardList, Lock, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import pool from "@/lib/db";
import { getSession } from "@/lib/session";
import { classementDuConcours } from "@/lib/resultats";
import { formatHeure, formatJour, heureServeur } from "@/lib/epreuves";
import { finDesSessions, inscriptionsFermees } from "@/lib/verrou";
import FilAriane from "../../FilAriane";
import FormHoraire from "./FormHoraire";
import ImportPdf from "./ImportPdf";
import BoutonRattrapage from "./BoutonRattrapage";
import RattrapageGroupe from "./RattrapageGroupe";
import ClotureConcours from "./ClotureConcours";
import FormCoefficients from "./FormCoefficients";
import PublierConcours from "./PublierConcours";
import AjoutEleve from "./AjoutEleve";
import SupprimerConcours from "./SupprimerConcours";
import Participants from "./Participants";
import ImportEleves from "./ImportEleves";
import Matieres from "./Matieres";
import { BoutonExplications } from "./import/[importId]/ValidationExplications";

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
  cloture_concours: "Clôture du concours",
  reouverture_concours: "Réouverture du concours",
  modification_coefficient: "Coefficient modifié",
  modification_reponse: "Bonne réponse modifiée",
  validation_explications: "Explications validées",
  publication_concours: "Concours publié",
  renommage_concours: "Concours renommé",
  ajout_eleve: "Élève ajouté",
  nouveau_code_eleve: "Nouveau code d'accès",
  modification_eleve: "Élève modifié",
  retrait_eleve: "Élève retiré du concours",
  ajout_matiere: "Matière ajoutée",
  modification_matiere: "Matière modifiée",
  suppression_matiere: "Matière supprimée",
  import_eleves: "Liste d'élèves importée",
};

// Bouton pleine largeur, même hauteur partout dans le tableau de préparation
const BOUTON_LARGE = "flex h-9 w-full items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-medium transition";

// Valeur du journal affichée simplement : date à l'heure de Paris, ou texte des champs modifiés
function lisible(valeur: string | null) {
  if (!valeur) return "";
  if (/^\d{4}-\d{2}-\d{2}T/.test(valeur)) return `${formatJour(new Date(valeur))}, ${formatHeure(new Date(valeur))}`;
  // Seuls les champs modifiés d'une question sont enregistrés en objet ; un nombre ou un texte s'affiche tel quel
  if (!valeur.startsWith("{")) return valeur;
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
  const concours = (await pool.query("SELECT id, nom, statut, clos_le FROM concours WHERE id = $1", [concoursId])).rows[0];
  if (!concours) redirect("/equipe");

  // Épreuves, créneaux et nombre de copies rendues par créneau
  const creneaux = (await pool.query(
    `SELECT e.id AS epreuve_id, m.nom AS matiere, e.duree_min, cr.id AS creneau_id, cr.session, cr.debut,
            (SELECT COUNT(*) FROM copies cp WHERE cp.creneau_id = cr.id) AS nb_copies,
            (SELECT COUNT(*) FROM copies cp WHERE cp.creneau_id = cr.id AND cp.rendue_le IS NOT NULL) AS nb_rendues,
            -- Élèves attendus : copie commencée sur ce créneau, ou inscrits dans cette session sans avoir passé l'épreuve ailleurs
            (SELECT COUNT(*) FROM inscriptions i WHERE i.concours_id = e.concours_id
               AND (EXISTS (SELECT 1 FROM copies cp WHERE cp.creneau_id = cr.id AND cp.eleve_id = i.eleve_id)
                    OR (i.session = cr.session AND NOT EXISTS (SELECT 1 FROM copies cp
                          WHERE cp.epreuve_id = e.id AND cp.eleve_id = i.eleve_id AND cp.creneau_id <> cr.id)))) AS nb_inscrits
     FROM epreuves e
     JOIN matieres m ON m.id = e.matiere_id
     JOIN creneaux cr ON cr.epreuve_id = e.id
     WHERE e.concours_id = $1
     ORDER BY e.ordre, cr.session`,
    [concoursId]
  )).rows;

  // Préparation des épreuves : questions, fichiers validés et imports en attente
  const preparation = (await pool.query(
    `SELECT e.id, m.nom AS matiere, e.nb_questions, e.duree_min,
            (SELECT COUNT(*) FROM questions q WHERE q.epreuve_id = e.id) AS nb_validees,
            (SELECT COUNT(*) FROM questions q WHERE q.epreuve_id = e.id AND q.bonne_reponse IS NOT NULL) AS nb_corrigees,
            (SELECT COUNT(*) FROM questions q WHERE q.epreuve_id = e.id AND q.bonne_reponse IS NOT NULL
               AND (q.explication IS NULL OR q.explication = '')) AS nb_sans_explication,
            (SELECT COUNT(*) FROM copies cp WHERE cp.epreuve_id = e.id) AS nb_copies,
            (SELECT i.fichier_nom FROM imports_ia i WHERE i.epreuve_id = e.id AND i.type = 'sujet' AND i.statut = 'valide'
             ORDER BY i.id DESC LIMIT 1) AS fichier_sujet,
            (SELECT i.fichier_nom FROM imports_ia i WHERE i.epreuve_id = e.id AND i.type = 'corrige' AND i.statut = 'valide'
             ORDER BY i.id DESC LIMIT 1) AS fichier_corrige,
            (SELECT i.id FROM imports_ia i WHERE i.epreuve_id = e.id AND i.statut = 'a_valider'
             ORDER BY i.id DESC LIMIT 1) AS import_attente
     FROM epreuves e JOIN matieres m ON m.id = e.matiere_id
     WHERE e.concours_id = $1 ORDER BY e.ordre`,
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
    `SELECT u.id, u.prenom, u.nom, u.email, i.session,
            EXISTS (SELECT 1 FROM copies cp JOIN epreuves e ON e.id = cp.epreuve_id
                    WHERE e.concours_id = i.concours_id AND cp.eleve_id = u.id) AS a_compose
     FROM inscriptions i JOIN users u ON u.id = i.eleve_id
     WHERE i.concours_id = $1 ORDER BY u.nom, u.prenom`,
    [concoursId]
  )).rows as { id: number; prenom: string; nom: string; email: string; session: Session; a_compose: boolean }[];

  const { matieres, notes, parEcole, nbClasses } = await classementDuConcours(concoursId);
  const ecoles = [...parEcole.values()];
  const clos = concours.statut === "clos";
  const brouillon = concours.statut === "brouillon";
  const inscriptionsCloses = await inscriptionsFermees(concoursId);

  // Ce que la suppression d'un brouillon effacerait, avec les chiffres réels
  const aSupprimer: string[] = [];
  if (brouillon) {
    const n = (await pool.query(
      `SELECT (SELECT COUNT(*) FROM epreuves WHERE concours_id = $1) AS epreuves,
              (SELECT COUNT(*) FROM questions q JOIN epreuves e ON e.id = q.epreuve_id WHERE e.concours_id = $1) AS questions,
              (SELECT COUNT(*) FROM imports_ia i JOIN epreuves e ON e.id = i.epreuve_id WHERE e.concours_id = $1) AS imports,
              (SELECT COUNT(*) FROM creneaux c JOIN epreuves e ON e.id = c.epreuve_id WHERE e.concours_id = $1) AS creneaux,
              (SELECT COUNT(*) FROM inscriptions WHERE concours_id = $1) AS inscriptions,
              (SELECT COUNT(*) FROM journal WHERE concours_id = $1) AS journal`,
      [concoursId]
    )).rows[0];
    aSupprimer.push(
      `${n.epreuves} épreuves et leurs coefficients`,
      `${n.questions} questions validées (énoncés, bonnes réponses, explications)`,
      `${n.imports} imports de PDF par l'IA (sujets, corrigés, explications)`,
      `${n.creneaux} horaires (session principale et rattrapage)`,
      `${n.inscriptions} inscriptions d'élèves`,
      `${n.journal} lignes du journal de ce concours`,
    );
  }
  // Corrigé déjà publié une fois : plus de reprogrammation ni d'inscription au rattrapage, même après réouverture
  const publie = concours.clos_le != null;

  // Coefficients du concours, regroupés par école
  const coefsParEcole = new Map<number, { id: number; nom: string; coefs: Record<number, number> }>();
  for (const c of (await pool.query(
    `SELECT ec.id, ec.nom, co.matiere_id, co.coef FROM coefficients co JOIN ecoles ec ON ec.id = co.ecole_id
     WHERE co.concours_id = $1 ORDER BY ec.id`,
    [concoursId]
  )).rows) {
    if (!coefsParEcole.has(c.id)) coefsParEcole.set(c.id, { id: c.id, nom: c.nom, coefs: {} });
    coefsParEcole.get(c.id)!.coefs[c.matiere_id] = c.coef;
  }
  const fin = await finDesSessions(concoursId);
  const attente = fin && fin.getTime() > heureServeur()
    ? `Clôture possible après la dernière épreuve : ${formatJour(fin)}, ${formatHeure(fin)}`
    : undefined;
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
    // Un brouillon n'est pas encore visible des élèves : personne ne peut y être absent
    const absences = brouillon ? [] : manquantes.filter((m) => (finParEpreuve.get(`${m.nom}|${el.session}`) ?? 0) < maintenant);
    return { ...el, manquantes, absences };
  });
  const enAlerte = situation.filter((s) => s.absences.length > 0);

  // Ordre d'affichage : classés selon la première école, puis non classés
  const premiere = ecoles[0];
  const tries = [...situation].sort(
    (a, b) => (premiere?.rangs.get(a.id) ?? 999) - (premiere?.rangs.get(b.id) ?? 999)
  );

  // Étapes de préparation d'un brouillon : ce qui est fait et ce qui manque, dans l'ordre du travail
  const sansSujet = preparation.filter((p) => Number(p.nb_validees) !== Number(p.nb_questions)).map((p) => p.matiere);
  const sansCorrige = preparation.filter((p) => Number(p.nb_corrigees) !== Number(p.nb_questions)).map((p) => p.matiere);
  const principales = creneaux.filter((c) => c.session === "principale");
  const problemesHoraires: string[] = [];
  principales.forEach((c, i) => {
    if (new Date(c.debut).getTime() <= maintenant) problemesHoraires.push(`${c.matiere} est déjà passée`);
    const prec = principales[i - 1];
    if (prec && new Date(c.debut).getTime() < new Date(prec.debut).getTime() + prec.duree_min * 60_000) {
      problemesHoraires.push(`${c.matiere} commence avant la fin de ${prec.matiere}`);
    }
  });
  const etapes = [
    { titre: "Sujets", ok: sansSujet.length === 0, detail: sansSujet.length ? `à importer : ${sansSujet.join(", ")}` : `les ${preparation.length} épreuves sont prêtes` },
    { titre: "Corrigés", ok: sansCorrige.length === 0, detail: sansCorrige.length ? `à importer : ${sansCorrige.join(", ")}` : `les ${preparation.length} corrigés sont validés` },
    { titre: "Horaires de la session principale", ok: problemesHoraires.length === 0, detail: problemesHoraires.length ? problemesHoraires.join(" ; ") : "à venir et dans l'ordre des épreuves" },
    { titre: "Participants", ok: eleves.length > 0, detail: eleves.length ? `${eleves.length} élèves inscrits` : "importez une liste ou ajoutez des élèves" },
  ];

  // Écoles proposées dans le formulaire d'ajout d'une matière
  const ecolesActives = (await pool.query("SELECT id, nom FROM ecoles WHERE actif ORDER BY id")).rows as { id: number; nom: string }[];

  // Les trois grandes étapes de la navigation ; l'étape en cours en anthracite, les autres en blanc
  const ACTIVE = "border-slate-900 bg-slate-900 text-white shadow-sm";
  const INACTIVE = "border-slate-200 bg-white text-slate-700";
  const etapesNav = [
    { nom: "Préparation", active: brouillon, plein: ACTIVE, contour: INACTIVE,
      liens: [{ libelle: "Matières", cible: "matieres" }, { libelle: "Épreuves (PDF)", cible: "preparation" }, { libelle: "Horaires", cible: "horaires" },
        { libelle: "Participants", cible: "participants" }, { libelle: "Coefficients", cible: "coefficients" }] },
    { nom: "Suivi", active: !brouillon && !clos, plein: ACTIVE, contour: INACTIVE,
      liens: [{ libelle: "Copies rendues", cible: "horaires" },
        ...(enAlerte.length > 0 ? [{ libelle: `Absences (${enAlerte.length})`, cible: "absences" }] : []),
        { libelle: "Journal", cible: "journal" }] },
    { nom: "Résultats", active: clos, plein: ACTIVE, contour: INACTIVE,
      liens: [{ libelle: "Notes et classement", cible: "notes" }] },
  ];

  // Sections du tableau de bord, affichées dans l'ordre utile à chaque étape du concours
  const sections: Record<string, ReactNode> = {
    preparation: (
            <section className="overflow-hidden rounded-xl bg-white shadow-sm">
              <h2 className="p-4 text-lg font-semibold">Préparation des épreuves (PDF lus par l&apos;IA)</h2>
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-slate-500">
                  <tr>
                    <th className="p-3">Épreuve</th>
                    <th className="p-3">Questions</th>
                    <th className="w-56 p-3">Sujet PDF</th>
                    <th className="w-56 p-3">Corrigé PDF</th>
                    <th className="w-64 p-3">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {preparation.map((p) => {
                    const aUnSujet = Number(p.nb_validees) > 0;
                    const aUnCorrige = aUnSujet && Number(p.nb_corrigees) === Number(p.nb_validees);
                    // Sujet, corrigé et questions modifiables tant qu'aucune copie n'est rendue et que rien n'attend de validation
                    const modifiable = !clos && !p.import_attente && Number(p.nb_copies) === 0;
                    return (
                      <tr key={p.id} className="border-t border-slate-100 align-top">
                        <td className="p-3 font-medium">{p.matiere}</td>
                        <td className="p-3">
                          {p.nb_validees} / {p.nb_questions} {Number(p.nb_validees) === Number(p.nb_questions) && <CircleCheck className="ml-1 inline size-4 align-[-3px] text-green-700" />}
                        </td>
                        {/* Colonne Sujet : état du fichier, puis le bouton d'import ou de remplacement */}
                        <td className="space-y-2 p-3">
                          <p>{aUnSujet ? <><CircleCheck className="mr-1 inline size-4 align-[-3px] text-green-700" />{p.fichier_sujet ?? "Données de démo"}</> : <span className="text-slate-400"><Circle className="mr-1 inline size-4 align-[-3px]" />Aucun sujet</span>}</p>
                          {modifiable && (
                            <ImportPdf type="sujet" epreuveId={p.id}
                              libelle={aUnSujet ? "Remplacer le sujet" : "Importer le sujet"}
                              confirmation={aUnCorrige ? "Le corrigé actuel sera effacé. Remplacer le sujet ?" : aUnSujet ? "Remplacer le sujet ?" : undefined} />
                          )}
                        </td>
                        {/* Colonne Corrigé : même principe, une fois le sujet validé */}
                        <td className="space-y-2 p-3">
                          <p>{aUnCorrige ? <><CircleCheck className="mr-1 inline size-4 align-[-3px] text-green-700" />{p.fichier_corrige ?? "Données de démo"}</> : <span className="text-slate-400"><Circle className="mr-1 inline size-4 align-[-3px]" />Aucun corrigé</span>}</p>
                          {modifiable && aUnSujet && (
                            <ImportPdf type="corrige" epreuveId={p.id}
                              libelle={aUnCorrige ? "Remplacer le corrigé" : "Importer le corrigé"}
                              confirmation={aUnCorrige ? "Remplacer le corrigé actuel ?" : undefined} />
                          )}
                        </td>
                        {/* Actions : modifier les questions, rédiger les explications manquantes */}
                        <td className="space-y-2 p-3">
                          {p.import_attente ? (
                            <Link href={`/equipe/concours/${concoursId}/import/${p.import_attente}`} className={`${BOUTON_LARGE} border border-red-300 bg-red-50 text-red-700 hover:border-red-500`}>
                              Import à valider
                            </Link>
                          ) : clos ? (
                            <p className="text-slate-500"><Lock className="mr-1 inline size-4 align-[-3px]" />Verrouillé (concours clos)</p>
                          ) : (
                            <>
                              {Number(p.nb_copies) > 0 && <p className="text-slate-500"><Lock className="mr-1 inline size-4 align-[-3px]" />Verrouillé (copies rendues)</p>}
                              {modifiable && aUnSujet && (
                                <Link href={`/equipe/concours/${concoursId}/epreuve/${p.id}/questions`}
                                  className={`${BOUTON_LARGE} border border-slate-300 bg-white text-slate-900 hover:border-slate-900 hover:bg-slate-900 hover:text-white`}>
                                  Modifier les questions
                                </Link>
                              )}
                              {/* Explications : possibles même après les copies, elles ne changent aucune note */}
                              {aUnCorrige && Number(p.nb_sans_explication) > 0 && (
                                <BoutonExplications epreuveId={p.id} nbManquantes={Number(p.nb_sans_explication)} />
                              )}
                            </>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>
    ),
    horaires: (
            <section className="overflow-hidden rounded-xl bg-white shadow-sm">
              <h2 className="p-4 text-lg font-semibold">Épreuves et horaires</h2>
              <table className="w-full table-fixed text-sm">
                <thead className="bg-slate-50 text-left text-slate-500">
                  <tr>
                    <th className="w-[28%] p-3">Épreuve</th>
                    <th className="w-[14%] p-3">Session</th>
                    <th className="p-3">Début (heure de Paris)</th>
                    <th className="w-[14%] p-3">Copies rendues</th>
                  </tr>
                </thead>
                <tbody>
                  {creneaux.map((c) => (
                    <tr key={c.creneau_id} className="border-t border-slate-100 transition-colors hover:bg-slate-50">
                      <td className="p-3 font-medium">{c.matiere} ({c.duree_min} min)</td>
                      <td className="p-3">
                        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${c.session === "rattrapage" ? "bg-jaune text-slate-900" : "bg-slate-100 text-slate-700"}`}>
                          {c.session === "rattrapage" ? "Rattrapage" : "Principale"}
                        </span>
                      </td>
                      <td className="p-3">
                        <FormHoraire creneauId={c.creneau_id} valeur={versChamp(new Date(c.debut))}
                          libelle={`${formatJour(new Date(c.debut))}, ${formatHeure(new Date(c.debut))}`}
                          verrouille={publie || Number(c.nb_copies) > 0 || (!brouillon && new Date(c.debut).getTime() <= maintenant)} />
                      </td>
                      <td className="p-3">{c.nb_rendues} / {c.nb_inscrits}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
    ),
    // Participants : import d'une liste PDF, ajout unitaire, correction et retrait, sans développeur
    participants: (
            <section className="overflow-x-auto rounded-xl bg-white shadow-sm">
              <h2 className="p-4 text-lg font-semibold">Participants ({eleves.length})</h2>
              {inscriptionsCloses ? (
                <p className="border-b border-slate-100 px-4 pb-3 text-sm text-slate-500">
                  <Lock className="mr-1 inline size-4 align-[-3px]" />Inscriptions closes : la session principale a commencé. Les absents passent par le rattrapage.
                </p>
              ) : (
                <div className="grid gap-6 border-b border-slate-100 p-4 md:grid-cols-2">
                  <div className="space-y-2">
                    <h3 className="font-medium">Importer une liste</h3>
                    <ImportEleves concoursId={concoursId} />
                  </div>
                  <div className="space-y-2">
                    <h3 className="font-medium">Ajouter un élève</h3>
                    <AjoutEleve concoursId={concoursId} />
                  </div>
                </div>
              )}
              <Participants concoursId={concoursId} verrouille={clos}
                eleves={eleves.map((e) => ({ id: e.id, prenom: e.prenom, nom: e.nom, email: e.email, session: e.session, aCompose: e.a_compose }))} />
            </section>
    ),
    // Matières du concours : ajout, modification et suppression tant que le concours est en brouillon
    matieres: (
            <section className="overflow-hidden rounded-xl bg-white shadow-sm">
              <h2 className="p-4 text-lg font-semibold">Matières ({preparation.length})</h2>
              <Matieres concoursId={concoursId} ecoles={ecolesActives} verrouille={!brouillon}
                matieres={preparation.map((p) => ({ epreuveId: p.id, nom: p.matiere, duree: p.duree_min, nbQuestions: p.nb_questions }))} />
            </section>
    ),
    coefficients: (
            <section className="overflow-x-auto rounded-xl bg-white shadow-sm">
              <h2 className="p-4 text-lg font-semibold">Coefficients par école</h2>
              <p className="px-4 pb-2 text-sm text-slate-500">
                Propres à ce concours. Une modification recalcule aussitôt les moyennes et les rangs, et elle est inscrite au journal.
              </p>
              <FormCoefficients concoursId={concoursId} ecoles={[...coefsParEcole.values()]} matieres={matieres} verrouille={clos} />
            </section>
    ),
    notes: (
            <section className="overflow-x-auto rounded-xl bg-white shadow-sm">
              <h2 className="p-4 text-lg font-semibold">Notes sur 20 et classement {clos ? "définitif" : "provisoire"}</h2>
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
                        {!publie && s.session === "principale" && s.absences.length > 0 && (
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
    ),
    journal: (
            <section className="overflow-x-auto rounded-xl bg-white shadow-sm">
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
    ),
  };
  const ordre = brouillon
    ? ["matieres", "preparation", "horaires", "participants", "coefficients", "notes", "journal"]
    : clos
      ? ["notes", "journal", "horaires", "participants", "coefficients", "preparation", "matieres"]
      : ["horaires", "notes", "participants", "coefficients", "preparation", "matieres", "journal"];

  return (
    <main className="flex-1 bg-slate-100 p-6 text-slate-900">
      <div className="mx-auto max-w-6xl space-y-6">
        <header className="space-y-2">
          <FilAriane etapes={[{ libelle: "Concours", href: "/equipe" }, { libelle: concours.nom }]} />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-3xl font-extrabold tracking-tight">{concours.nom}</h1>
              <p className="text-sm text-slate-500">
                {eleves.length} élèves inscrits, {nbClasses} classés {clos ? "(résultats définitifs)" : "à ce jour"}
              </p>
            </div>
            {brouillon ? (
              <SupprimerConcours concoursId={concoursId} aSupprimer={aSupprimer} />
            ) : (
              <ClotureConcours concoursId={concoursId} clos={clos} attente={attente} />
            )}
          </div>
        </header>

        {/* Navigation fixe : un clic mène à la section ; l'étape en cours du concours est mise en avant */}
        <nav className="sticky top-0 z-10 -mx-2 flex flex-wrap justify-center gap-3 rounded-xl bg-slate-100/90 px-2 py-3 backdrop-blur">
          {etapesNav.map((etape) => (
            <div key={etape.nom} className={`flex flex-wrap items-center gap-1.5 rounded-xl border px-2 py-1.5 ${etape.active ? etape.plein : etape.contour}`}>
              <span className={`rounded-lg px-2 py-0.5 text-sm font-bold ${etape.active ? "bg-jaune text-slate-900" : ""}`}>{etape.nom}</span>
              {etape.liens.map((l) => (
                <a key={l.libelle} href={`#${l.cible}`}
                  className={`rounded-lg px-2 py-0.5 text-sm transition ${etape.active ? "hover:bg-white/15" : "hover:bg-slate-100"}`}>
                  {l.libelle}
                </a>
              ))}
            </div>
          ))}
        </nav>

        {/* Brouillon : les étapes à terminer avant la publication, rien n'est encore visible côté élèves */}
        {brouillon && (
          <section className="rounded-xl border border-slate-300 bg-white p-4">
            <h2 className="flex items-center gap-2 text-lg font-semibold"><ClipboardList className="size-5" />Étapes de préparation</h2>
            <p className="mb-3 text-sm text-slate-500">Les élèves ne voient pas encore ce concours. Publiez-le quand tout est prêt.</p>
            <ol className="space-y-2 text-sm">
              {etapes.map((e, i) => (
                <li key={e.titre} className="flex gap-2">
                  {e.ok
                    ? <CircleCheck className="size-5 flex-none text-green-700" aria-label="Fait" />
                    : <Circle className="size-5 flex-none text-slate-400" aria-label="À faire" />}
                  <span>
                    <span className="font-medium">{i + 1}. {e.titre}</span>
                    <span className={e.ok ? "text-slate-500" : "text-amber-700"}> : {e.detail}</span>
                  </span>
                </li>
              ))}
            </ol>
            <div className="mt-4"><PublierConcours concoursId={concoursId} pret={etapes.every((e) => e.ok)} /></div>
          </section>
        )}

        {/* Concours clos : résultats figés et corrigé visible par les élèves */}
        {clos && (
          <p className="rounded-xl border border-green-300 bg-green-50 p-3 text-sm">
            <Lock className="mr-1 inline size-4 align-[-3px]" />Concours clos le {formatJour(new Date(concours.clos_le))} à {formatHeure(new Date(concours.clos_le))} :
            notes et rangs définitifs, corrigé visible par les élèves. Plus aucune modification possible sans réouverture.
          </p>
        )}

        {/* Alerte : élèves absents à une épreuve déjà terminée */}
        {enAlerte.length > 0 && (
          <section id="absences" className="scroll-mt-24 rounded-xl border border-amber-300 bg-amber-50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 font-semibold"><TriangleAlert className="size-5 text-amber-600" />{enAlerte.length} élève{enAlerte.length > 1 ? "s" : ""} non classé{enAlerte.length > 1 ? "s" : ""} pour absence</h2>
              {!publie && enAlerte.some((s) => s.session === "principale") && (
                <RattrapageGroupe concoursId={concoursId}
                  eleveIds={enAlerte.filter((s) => s.session === "principale").map((s) => s.id)} />
              )}
            </div>
            <ul className="mt-2 list-inside list-disc text-sm">
              {enAlerte.map((s) => (
                <li key={s.id}>
                  {s.prenom} {s.nom} (session {s.session}) : {s.absences.map((m) => m.nom).join(", ")}
                  {!publie && s.session === "principale" && (
                    <span className="ml-2"><BoutonRattrapage concoursId={concoursId} eleveId={s.id} /></span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        {ordre.map((cle) => <div key={cle} id={cle} className="scroll-mt-24">{sections[cle]}</div>)}
      </div>
    </main>
  );
}
