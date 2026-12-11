import "server-only";
import pool from "@/lib/db";

export type EtatEpreuve = "a_venir" | "en_cours" | "rendue" | "non_passee";

export type EpreuveEleve = {
  epreuveId: number;
  concoursId: number;
  concours: string;
  concoursClos: boolean;
  session: "principale" | "rattrapage";
  matiere: string;
  dureeMin: number;
  nbQuestions: number;
  creneauId: number;
  debut: Date;
  fin: Date;
  etat: EtatEpreuve;
  copieId: number | null;
};

// Rend automatiquement les copies dont l'heure de fin est passée (élève parti avant la fin)
export async function cloreCopiesExpirees(eleveId: number) {
  await pool.query(
    `UPDATE copies cp
     SET rendue_le = cr.debut + e.duree_min * interval '1 minute', mode_rendu = 'auto'
     FROM creneaux cr, epreuves e
     WHERE cp.creneau_id = cr.id AND cp.epreuve_id = e.id
       AND cp.eleve_id = $1 AND cp.rendue_le IS NULL
       AND now() >= cr.debut + e.duree_min * interval '1 minute'`,
    [eleveId]
  );
}

// Les épreuves de l'élève, dans l'ordre du concours ; le créneau affiché est celui de sa copie s'il a déjà composé,
// sinon celui de sa session (principale ou rattrapage)
export async function epreuvesDeLEleve(eleveId: number): Promise<EpreuveEleve[]> {
  await cloreCopiesExpirees(eleveId);

  const res = await pool.query(
    `SELECT e.id AS epreuve_id, c.id AS concours_id, c.nom AS concours, c.statut AS concours_statut, i.session, m.nom AS matiere, e.duree_min, e.nb_questions,
            COALESCE(crc.id, cr.id) AS creneau_id, COALESCE(crc.debut, cr.debut) AS debut, cp.id AS copie_id, cp.rendue_le
     FROM inscriptions i
     JOIN concours c ON c.id = i.concours_id AND c.statut IN ('publie', 'rattrapage', 'clos')
     JOIN epreuves e ON e.concours_id = i.concours_id
     JOIN matieres m ON m.id = e.matiere_id
     JOIN creneaux cr ON cr.epreuve_id = e.id AND cr.session = i.session
     LEFT JOIN copies cp ON cp.epreuve_id = e.id AND cp.eleve_id = i.eleve_id
     LEFT JOIN creneaux crc ON crc.id = cp.creneau_id
     WHERE i.eleve_id = $1
     ORDER BY c.id, e.ordre`,
    [eleveId]
  );

  const maintenant = Date.now();
  return res.rows.map((r) => {
    const debut = new Date(r.debut);
    const fin = new Date(debut.getTime() + r.duree_min * 60_000);

    // Concours clos : une épreuve sans copie rendue est définitivement « non passée »
    const clos = r.concours_statut === "clos";
    let etat: EtatEpreuve = "non_passee";
    if (r.rendue_le) etat = "rendue";
    else if (!clos && maintenant < debut.getTime()) etat = "a_venir";
    else if (!clos && maintenant < fin.getTime()) etat = "en_cours";

    return {
      epreuveId: r.epreuve_id,
      concoursId: r.concours_id,
      concours: r.concours,
      concoursClos: clos,
      session: r.session,
      matiere: r.matiere,
      dureeMin: r.duree_min,
      nbQuestions: r.nb_questions,
      creneauId: r.creneau_id,
      debut,
      fin,
      etat,
      copieId: r.copie_id,
    };
  });
}

// Affichage des dates à l'heure de Paris (le serveur en ligne tourne en heure universelle)
const fuseau = { timeZone: "Europe/Paris" } as const;

export function formatJour(d: Date) {
  return d.toLocaleDateString("fr-FR", { ...fuseau, weekday: "long", day: "numeric", month: "long" });
}

export function formatHeure(d: Date) {
  return d.toLocaleTimeString("fr-FR", { ...fuseau, hour: "2-digit", minute: "2-digit" });
}

// Heure du serveur, transmise au navigateur pour caler les chronos
export function heureServeur() {
  return Date.now();
}
