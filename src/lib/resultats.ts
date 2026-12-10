import "server-only";
import pool from "@/lib/db";

export type NoteEpreuve = { matiereId: number; matiere: string; note: number | null };
export type ResultatEcole = {
  ecole: string;
  statut: "classe" | "non_classe";
  moyenne: number | null;
  rang: number | null;
  nbClasses: number;
};

// Arrondi à 2 décimales
const arrondi = (x: number) => Math.round(x * 100) / 100;

// Note sur 20 de chaque copie rendue du concours, calculée à partir des réponses et du corrigé validé
async function notesDuConcours(concoursId: number) {
  const res = await pool.query(
    `SELECT cp.eleve_id, e.matiere_id, e.nb_questions, e.points_bonne, e.points_mauvaise,
            COUNT(*) FILTER (WHERE r.choix = q.bonne_reponse) AS bonnes,
            COUNT(*) FILTER (WHERE r.choix IS NOT NULL AND r.choix <> q.bonne_reponse) AS mauvaises
     FROM copies cp
     JOIN epreuves e ON e.id = cp.epreuve_id AND e.concours_id = $1
     JOIN questions q ON q.epreuve_id = e.id
     LEFT JOIN reponses r ON r.copie_id = cp.id AND r.question_id = q.id
     WHERE cp.rendue_le IS NOT NULL
     GROUP BY cp.id, cp.eleve_id, e.matiere_id, e.nb_questions, e.points_bonne, e.points_mauvaise`,
    [concoursId]
  );

  // notes.get(eleveId).get(matiereId) = note sur 20
  const notes = new Map<number, Map<number, number>>();
  for (const r of res.rows) {
    const points = Number(r.bonnes) * Number(r.points_bonne) + Number(r.mauvaises) * Number(r.points_mauvaise);
    const note = arrondi(Math.max(0, (points / r.nb_questions) * 20)); // jamais sous 0
    if (!notes.has(r.eleve_id)) notes.set(r.eleve_id, new Map());
    notes.get(r.eleve_id)!.set(r.matiere_id, note);
  }
  return notes;
}

// Notes, moyennes et rangs provisoires de tous les élèves inscrits, école par école
export async function classementDuConcours(concoursId: number) {
  const notes = await notesDuConcours(concoursId);

  const matieres = (await pool.query(
    `SELECT m.id, m.nom FROM epreuves e JOIN matieres m ON m.id = e.matiere_id
     WHERE e.concours_id = $1 ORDER BY m.ordre`,
    [concoursId]
  )).rows as { id: number; nom: string }[];

  const coefs = (await pool.query(
    `SELECT ec.id AS ecole_id, ec.nom, co.matiere_id, co.coef
     FROM coefficients co JOIN ecoles ec ON ec.id = co.ecole_id AND ec.actif
     WHERE co.concours_id = $1 ORDER BY ec.id`,
    [concoursId]
  )).rows;

  const inscrits = (await pool.query("SELECT eleve_id FROM inscriptions WHERE concours_id = $1", [concoursId]))
    .rows.map((r) => r.eleve_id as number);

  // Coefficients regroupés par école
  const ecoles = new Map<number, { nom: string; coefs: Map<number, number> }>();
  for (const c of coefs) {
    if (!ecoles.has(c.ecole_id)) ecoles.set(c.ecole_id, { nom: c.nom, coefs: new Map() });
    ecoles.get(c.ecole_id)!.coefs.set(c.matiere_id, c.coef);
  }

  // Seuls les élèves qui ont une note dans toutes les épreuves sont classés
  const complets = inscrits.filter((id) => matieres.every((m) => notes.get(id)?.has(m.id)));

  // Pour chaque école : moyenne pondérée, puis rang (ex aequo = même rang)
  const parEcole = new Map<number, { nom: string; moyennes: Map<number, number>; rangs: Map<number, number> }>();
  for (const [ecoleId, ecole] of ecoles) {
    const moyennes = new Map<number, number>();
    for (const id of complets) {
      let somme = 0;
      let totalCoefs = 0;
      for (const m of matieres) {
        const coef = ecole.coefs.get(m.id) ?? 0;
        somme += notes.get(id)!.get(m.id)! * coef;
        totalCoefs += coef;
      }
      moyennes.set(id, arrondi(somme / totalCoefs));
    }

    // Rang = 1 + nombre d'élèves avec une moyenne strictement supérieure
    const rangs = new Map<number, number>();
    for (const [id, moyenne] of moyennes) {
      rangs.set(id, 1 + [...moyennes.values()].filter((autre) => autre > moyenne).length);
    }
    parEcole.set(ecoleId, { nom: ecole.nom, moyennes, rangs });
  }

  return { matieres, notes, parEcole, nbClasses: complets.length };
}

// Résultats provisoires d'un élève : notes par épreuve, moyenne et rang par école
export async function resultatsDeLEleve(concoursId: number, eleveId: number) {
  const { matieres, notes, parEcole, nbClasses } = await classementDuConcours(concoursId);

  const notesEleve: NoteEpreuve[] = matieres.map((m) => ({
    matiereId: m.id,
    matiere: m.nom,
    note: notes.get(eleveId)?.get(m.id) ?? null,
  }));
  const epreuvesRestantes = notesEleve.filter((n) => n.note === null).length;

  const ecoles: ResultatEcole[] = [...parEcole.values()].map((e) => ({
    ecole: e.nom,
    statut: e.moyennes.has(eleveId) ? "classe" : "non_classe",
    moyenne: e.moyennes.get(eleveId) ?? null,
    rang: e.rangs.get(eleveId) ?? null,
    nbClasses,
  }));

  return { notes: notesEleve, epreuvesRestantes, ecoles };
}

// Résultats définitifs d'un élève, lus dans les tables remplies à la clôture
export async function resultatsDefinitifs(concoursId: number, eleveId: number) {
  const notes = (await pool.query(
    `SELECT m.id AS matiere_id, m.nom AS matiere, rn.note
     FROM epreuves e JOIN matieres m ON m.id = e.matiere_id
     LEFT JOIN resultats_notes rn ON rn.concours_id = e.concours_id AND rn.matiere_id = m.id AND rn.eleve_id = $2
     WHERE e.concours_id = $1 ORDER BY m.ordre`,
    [concoursId, eleveId]
  )).rows;

  const ecoles = (await pool.query(
    `SELECT ec.nom AS ecole, re.statut, re.moyenne, re.rang,
            (SELECT COUNT(*) FROM resultats_ecoles r2
             WHERE r2.concours_id = re.concours_id AND r2.ecole_id = re.ecole_id AND r2.statut = 'classe') AS nb_classes
     FROM resultats_ecoles re JOIN ecoles ec ON ec.id = re.ecole_id
     WHERE re.concours_id = $1 AND re.eleve_id = $2 ORDER BY ec.id`,
    [concoursId, eleveId]
  )).rows;

  const notesEleve: NoteEpreuve[] = notes.map((n) => ({
    matiereId: n.matiere_id,
    matiere: n.matiere,
    note: n.note === null ? null : Number(n.note),
  }));
  return {
    notes: notesEleve,
    epreuvesRestantes: notesEleve.filter((n) => n.note === null).length,
    ecoles: ecoles.map((e): ResultatEcole => ({
      ecole: e.ecole,
      statut: e.statut,
      moyenne: e.moyenne === null ? null : Number(e.moyenne),
      rang: e.rang,
      nbClasses: Number(e.nb_classes),
    })),
  };
}
