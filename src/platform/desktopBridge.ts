/**
 * Pont vers le programme Windows (la coquille du dossier `bureau/`), seul fichier qui lit `window.trackerBureau`.
 * Dans un navigateur et sur le téléphone, ce pont n'existe pas : `desktopBridge()` rend `null` et rien de ce qui en
 * dépend ne s'exécute.
 *
 * La coquille lit et écrit le dossier mémoire pour la page. Chaque fonction rend une promesse de
 * `{ ok: true, valeur }` ou `{ ok: false, code, message }` et ne rejette pas pour une erreur du disque. Les chemins
 * de fichier sont relatifs à une racine : `memoire` (le dossier retenu) ou `candidat` (le dossier proposé ou choisi,
 * en lecture seule jusqu'à son adoption) ; la page ne donne jamais de chemin absolu.
 *
 * Les types sont décrits ici, à la main : ceux de la coquille emploient les types de Node, que l'application n'a pas.
 * La tâche à attendre avant de fermer la fenêtre s'y pose aussi (`onDesktopClose`, lot 232), et une ligne du journal
 * daté du programme (`noteJournal`, lot 242-2). Le téléphone branché par câble s'y lit, s'y écrit et s'y met de côté, jamais effacé (`telephone`, élément 217) : `phoneCable.ts`.
 * La montre branchée au PC (`montre`, lot 295) : `watchCable.ts`.
 */

/** Code d'une erreur du pont, lisible par `fileErrorCode`. */
export type BridgeErrorCode = 'NOT_FOUND' | 'PERMISSION' | 'NO_SPACE' | 'UNKNOWN';

export type BridgeAnswer<T> = { ok: true; valeur: T } | { ok: false; code: BridgeErrorCode; message: string };

/** Racine d'un chemin de fichier : le dossier retenu, ou le dossier proposé ou choisi (lecture seule). */
export type DesktopRoot = 'memoire' | 'candidat';

/** Le dossier retenu, au lancement. */
export type DesktopOpening =
  /** Aucun dossier retenu : premier lancement, ou dossier oublié. */
  | { etat: 'aucun' }
  /** Le dossier retenu s'ouvre, ou n'existe plus (il n'est jamais recréé). */
  | { etat: 'pret' | 'introuvable'; chemin: string; oneDrive: boolean }
  /** Le dossier retenu ne se lit pas ; `chemin` vaut `null` quand c'est le réglage du programme qui ne se lit pas. */
  | { etat: 'illisible'; chemin: string | null; oneDrive: boolean; code: BridgeErrorCode; detail: string };

/** Dossier proposé au premier lancement (il peut ne pas exister encore). */
export interface DesktopProposal {
  chemin: string;
  /** Vrai si le dossier proposé est lui-même dans OneDrive. */
  oneDrive: boolean;
  /** Vrai si Documents est dans OneDrive, d'où un dossier proposé hors de Documents. */
  documentsOneDrive: boolean;
}

/** Dossier désigné dans la fenêtre de Windows. */
export interface DesktopChoice {
  chemin: string;
  /** Son nom (le chemin entier pour la racine d'un disque). */
  nom: string;
  /** Noms de ce qu'il contient. */
  noms: string[];
  oneDrive: boolean;
}

/** Pourquoi la coquille refuse un dossier désigné (`RaisonRefus` de `bureau/essaiEcriture.ts`) ; phrases : `folderRefusal.ts`. */
export type DesktopRefusalReason =
  'systeme' | 'lectureSeule' | 'plein' | 'protege' | 'acces' | 'nomPris' | 'programme' | 'copies' | 'introuvable';

/** Issue de l'adoption d'un dossier mémoire, telle que la coquille la rend (`Adoption` de `bureau/memoire.ts`). */
export type DesktopAdoption =
  /** Le dossier est retenu ; `cree` : il n'existait pas. */
  | { issue: 'adopte'; chemin: string; oneDrive: boolean; cree: boolean }
  /**
   * Refusé, rien de retenu : `conseil`, un dossier où l'écriture marche (`null` si une mémoire est en service) ;
   * `garde`, la mémoire restée en service, `null` sinon.
   */
  | { issue: 'refuse'; raison: DesktopRefusalReason; chemin: string; conseil: string | null; garde: string | null };

export interface DesktopEntry {
  name: string;
  kind: 'file' | 'directory';
  size: number;
  mtimeMs: number;
}

export interface DesktopFileTarget {
  racine: DesktopRoot;
  chemin: string;
}

export interface DesktopMemoryBridge {
  ouvrir(): Promise<BridgeAnswer<DesktopOpening>>;
  /** Pose le dossier proposé comme candidat. */
  proposer(): Promise<BridgeAnswer<DesktopProposal>>;
  /** Fenêtre de Windows ; `null` si l'utilisateur renonce. Pose le dossier choisi comme candidat. */
  choisir(argument?: { titre?: string; documents?: boolean }): Promise<BridgeAnswer<DesktopChoice | null>>;
  /**
   * Retient le candidat (ou son sous-dossier `Tracker` : `descendre`), en le créant s'il manque, une fois l'écriture
   * essayée. `conseil` : le dossier conseillé par le dernier refus, à la place du candidat.
   */
  adopter(argument?: { descendre?: boolean; conseil?: boolean }): Promise<BridgeAnswer<DesktopAdoption>>;
  oublier(): Promise<BridgeAnswer<null>>;
  lister(argument: DesktopFileTarget): Promise<BridgeAnswer<DesktopEntry[]>>;
  lireTexte(argument: DesktopFileTarget): Promise<BridgeAnswer<string | null>>;
  lireOctets(argument: DesktopFileTarget): Promise<BridgeAnswer<Uint8Array | null>>;
  stat(argument: DesktopFileTarget): Promise<BridgeAnswer<{ size: number; mtimeMs: number } | null>>;
  ecrireTexte(argument: DesktopFileTarget & { texte: string }): Promise<BridgeAnswer<null>>;
  ecrireOctets(argument: DesktopFileTarget & { octets: Uint8Array }): Promise<BridgeAnswer<null>>;
  effacer(argument: DesktopFileTarget): Promise<BridgeAnswer<null>>;
  /** Efface un sous-dossier vide ; refusé s'il contient encore quelque chose. */
  effacerDossier(argument: DesktopFileTarget): Promise<BridgeAnswer<null>>;
}

/** Par où le téléphone est lu : le Wi-Fi (`sansFil`) ou le câble. */
export type DesktopPhoneChannel = 'sansFil' | 'cable';

/** État du téléphone, par le Wi-Fi ou par le câble, lu par la coquille. */
export type DesktopPhoneState =
  /**
   * Un téléphone prêt à être lu ; `nom` est son modèle ; `canal` : par où, absent d'une coquille plus ancienne (le
   * câble) ; `ecriture` : vrai si ce canal sait aussi y écrire et y déposer en ce moment, absent d'une coquille plus
   * ancienne ; `itineraires` : vrai si ce canal liste aussi `itineraires/`, absent d'une coquille qui ne le dit pas ;
   * `enregistrement` : vrai si le téléphone tient un service de premier plan (rien n'y est alors écrit : `ecriture`
   * est faux), absent d'une coquille ou d'un téléphone qui ne le disent pas.
   */
  | { etat: 'pret'; nom: string; canal?: DesktopPhoneChannel; ecriture?: boolean; itineraires?: boolean; enregistrement?: boolean }
  /** Rien de branché, ou rien de vu. */
  | { etat: 'absent' }
  /** Le téléphone attend que l'utilisateur accepte cet ordinateur. */
  | { etat: 'autorisation' }
  /** Le téléphone est vu mais ne répond pas. */
  | { etat: 'horsLigne' }
  /** L'outil du débogage USB n'est pas sur le poste ; `dossier` est celui où copier son dossier `platform-tools`. */
  | { etat: 'adbIntrouvable'; dossier: string }
  /** Un autre programme tient la liaison avec le téléphone. */
  | { etat: 'occupe' }
  /** Plusieurs appareils sont branchés : refusé. */
  | { etat: 'plusieurs'; nombre: number };

/**
 * Fichier du téléphone : chemin relatif à `Documents/Tracker` (racine, `sessions/`, `itineraires/`, `reglages/`,
 * `journaux/`), taille en octets, date à la seconde.
 */
export interface DesktopPhoneFile {
  chemin: string;
  taille: number;
  dateMs: number;
}

/**
 * Le dossier `Documents/Tracker` du téléphone branché. La lecture est là depuis le lot 2 ; l'écriture et la mise de
 * côté (élément 217, sous-lot 3c) manquent à une coquille plus ancienne. Rien n'y efface un fichier : un retrait est
 * un déplacement dans un dépôt de la corbeille de la mémoire du téléphone (`corbeille/<dépôt>/`, lot 242-1).
 */
export interface DesktopPhoneBridge {
  etat(): Promise<BridgeAnswer<DesktopPhoneState>>;
  /** `NOT_FOUND` si le dossier est absent du téléphone ; `UNKNOWN` si le téléphone n'est pas prêt ou s'est perdu. */
  lister(): Promise<BridgeAnswer<DesktopPhoneFile[]>>;
  /** Octets d'un fichier rendu par le dernier `lister` seulement ; `UNKNOWN` pour tout échec. */
  lireOctets(argument: { chemin: string }): Promise<BridgeAnswer<Uint8Array>>;
  /** Vrai si l'application du téléphone enregistre (rien n'y est alors écrit) ; après un `lister`. */
  enregistrement():Promise<BridgeAnswer<boolean>>;
  /**
   * Écrit un fichier de la liste fermée de la coquille (`sessions/`, `itineraires/`, `reglages/`, `tracker.json`,
   * `fc-repos.json`, et le seul `corbeille/<dépôt>/depose.json`, jamais par-dessus un autre) après un `lister`, et rend
   * le fichier tel qu'il est sur le téléphone ; `PERMISSION` hors liste ou pendant un enregistrement.
   */
  ecrireOctets(argument: { chemin: string; octets: Uint8Array }): Promise<BridgeAnswer<DesktopPhoneFile>>;
  /** Noms des sous-dossiers de la corbeille du téléphone (`dossier` : `corbeille`, seule valeur admise). */
  listerCorbeille(argument: { dossier: string }): Promise<BridgeAnswer<string[]>>;
  /**
   * Déplace un fichier du dernier `lister` (`sessions/` ou `itineraires/`) dans un dépôt de la corbeille du téléphone,
   * sous `vers` (`corbeille/<dépôt>/<même nom>`), sans jamais écraser ; refusé si le dépôt ne tient pas `depose.json`,
   * si le fichier a changé depuis le listage, ou pendant un enregistrement.
   */
  mettreDeCote(argument: { chemin: string; vers: string }): Promise<BridgeAnswer<null>>;
  /** Le dossier des copies de sécurité, chemin absolu (lot 242-3). */
  dossierCopies(): Promise<BridgeAnswer<string>>;
  /**
   * Ouvre la fenêtre de choix d'un dossier de Windows (`titre`) ; la coquille retient le dossier choisi, sauf s'il est
   * dans la mémoire ou la contient, ou si rien ne s'y écrit. Rend l'issue et le dossier des copies après le choix.
   * `conseil` : retient sans fenêtre le dossier conseillé par le dernier refus.
   */
  choisirDossierCopies(argument?: { titre?: string; conseil?: boolean }): Promise<BridgeAnswer<DesktopCopiesChoice>>;
  /** Ouvre dans l'explorateur le dossier des copies ou l'une de ses copies ; tout autre chemin est refusé. */
  ouvrirCopie(argument: { chemin: string }): Promise<BridgeAnswer<null>>;
  /**
   * Garde l'ancienne version `octets` du fichier `chemin`, sur le point d'être remplacé dans la mémoire de `cote`, dans
   * le dossier des copies (lot 368) ; rend le dossier de cette copie, le même pendant tout un lancement.
   */
  garderRemplace(argument: { cote: 'ordinateur' | 'telephone'; chemin: string; octets: Uint8Array }): Promise<BridgeAnswer<string>>;
  /** Les copies interrompues laissées par les versions d'avant le lot 368 : combien, et leur poids en octets. */
  copiesInterrompues(): Promise<BridgeAnswer<{ nombre: number; octets: number }>>;
  /** Les met à la corbeille de Windows, reconnues par la coquille seule ; rend combien. */
  jeterCopiesInterrompues(): Promise<BridgeAnswer<number>>;
}

/** Issue du choix du dossier des copies, telle que la coquille la rend (`ChoixCopies` de `bureau/copieSecurite.ts`). */
export type DesktopCopiesChoice =
  | { issue: 'choisi' | 'annule' | 'memoire'; dossier: string }
  /** Rien ne s'écrit dans `chemin` ; `conseil` seulement si le dossier actuel ne convient pas non plus, sinon `garde`. */
  | { issue: 'refuse'; dossier: string; chemin: string; raison: DesktopRefusalReason; conseil: string | null; garde: string | null };

/**
 * Ce que la coquille a lu du pare-feu de Windows : seul `bloque` s'affirme ; `inconnu` quand rien n'a pu être lu (une
 * coquille sans relevé du pare-feu, d'avant le lot 250-5, ne dit jamais `ouvert` avec certitude).
 */
export type DesktopFirewall = 'ouvert' | 'bloque' | 'inconnu';

/** Issue de la demande d'autorisation au pare-feu de Windows. */
export type DesktopAuthorizationOutcome = 'accordee' | 'refusee' | 'echec';

/** Réponse de la demande d'autorisation : son issue, pourquoi elle a échoué (en français), et l'état relu après. */
export interface DesktopWirelessAuthorization {
  issue: DesktopAuthorizationOutcome;
  detail?: string;
  etat: DesktopWirelessState;
}

/** Fenêtre de liaison d'un téléphone, ouverte pour 2 minutes ou jusqu'à la liaison. */
export interface DesktopWirelessPairing {
  /** Adresse du PC sur le réseau, à taper sur le téléphone si celui-ci ne le trouve pas seul. */
  adresse: string;
  port: number;
  /** Code de 6 chiffres. */
  code: string;
  /** Heure de fermeture (horloge du PC), en millisecondes depuis 1970. */
  expireA: number;
  /** Millisecondes avant la fermeture, au moment de la réponse. */
  restantMs: number;
}

/** État du sans-fil du PC. */
export interface DesktopWirelessState {
  /** Choisi par l'utilisateur, retenu d'un lancement à l'autre. */
  actif: boolean;
  /** Vrai si le PC attend un téléphone sur au moins une adresse. */
  ecoute: boolean;
  port: number | null;
  adresses: string[];
  pareFeu: DesktopFirewall;
  /** Le pare-feu bloque et l'autorisation de Tracker suffirait ; absent d'une coquille plus ancienne. */
  pareFeuReparable?: boolean;
  /** Pourquoi le PC n'écoute pas alors que le sans-fil est activé ; phrase de la coquille, en français. */
  erreur: string | null;
  appairage: DesktopWirelessPairing | null;
  /** Codes faux de la dernière fenêtre de liaison, et l'adresse d'où venait le dernier. */
  codesFaux?: { nombre: number; adresse: string } | null;
  /** Téléphones reliés en ce moment. */
  relies: { id: string; nom: string }[];
}

/**
 * Pourquoi un téléphone relié est parti : il a fermé la liaison (`ferme`, Tracker a quitté son écran), il ne répondait
 * plus (`silence`), il a été retiré (`retire`), le sans-fil a été éteint (`eteint`), ou la liaison a cassé (`coupure`).
 */
export type DesktopDepartureReason = 'ferme' | 'silence' | 'retire' | 'eteint' | 'coupure';

/** Un téléphone relié au PC (par le code), et s'il l'est en ce moment. */
export interface DesktopWirelessPhone {
  id: string;
  nom: string;
  /** Heure de la première liaison, en millisecondes depuis 1970. */
  ajouteLe: number;
  /** Dernière fois vu ; `null` dans un registre écrit avant que chaque arrivée le pose. */
  vuLe: number | null;
  relie: boolean;
  /**
   * Heure du dernier départ pendant ce lancement du programme, en millisecondes depuis 1970 ; `null` s'il est relié ou
   * n'est pas parti depuis le lancement.
   */
  partiLe?: number | null;
  /** Raison de ce départ, `null` avec `partiLe`. */
  raisonDepart?: DesktopDepartureReason | null;
}

/** Le sans-fil du PC : écoute, fenêtre de liaison, téléphones reliés. */
export interface DesktopWirelessBridge {
  etat(): Promise<BridgeAnswer<DesktopWirelessState>>;
  /** Allume ou éteint ; rend l'état qui suit. */
  activer(argument: { actif: boolean }): Promise<BridgeAnswer<DesktopWirelessState>>;
  /** Refusée si le sans-fil est éteint ou sans réseau. */
  ouvrirAppairage(): Promise<BridgeAnswer<DesktopWirelessPairing>>;
  telephones(): Promise<BridgeAnswer<DesktopWirelessPhone[]>>;
  /** Vrai si le téléphone était relié. */
  retirer(argument: { id: string }): Promise<BridgeAnswer<boolean>>;
  /** Demande à Windows d'autoriser Tracker sur le réseau. */
  autoriser(): Promise<BridgeAnswer<DesktopWirelessAuthorization>>;
  /** Dit aux téléphones reliés qu'une synchronisation commence ou finit : ils gardent leur écran allumé jusque-là. */
  synchro(argument: { actif: boolean }): Promise<BridgeAnswer<null>>;
  /** Le rappel reçoit l'avis de chaque arrivée ; rend la fonction qui se désabonne. */
  surArrivee(rappel: (avis: unknown) => void): () => void;
  /** Le rappel reçoit l'avis de chaque départ ; rend la fonction qui se désabonne. */
  surDepart(rappel: (avis: unknown) => void): () => void;
}

/** L'application du téléphone que le programme emporte : sa version et la présence de l'APK (lot 249). */
export interface DesktopAppState {
  version: string;
  disponible: boolean;
}

/** Pourquoi le téléphone a refusé l'installation ; `autre` porte le message d'Android dans `detail`. */
export type DesktopAppRefusal = 'versionPlusRecente' | 'signature' | 'usbCoupee' | 'memoirePleine' | 'autre';

/**
 * Issue d'une installation par le câble : installée sur le téléphone `nom` (son modèle), refusée par le téléphone
 * (`detail` : le message d'Android), rien d'envoyé pendant un enregistrement sur le téléphone (`enregistrement`), ou
 * rien d'envoyé, le téléphone n'étant pas prêt (son état).
 */
export type DesktopAppInstall =
  | { etat: 'installee'; nom: string }
  | { etat: 'refusee'; raison: DesktopAppRefusal; detail: string }
  | { etat: 'enregistrement' }
  | Exclude<DesktopPhoneState, { etat: 'pret' }>;

/** L'APK de la même version que le programme, rangée dans ses ressources par l'installeur (lot 249). */
export interface DesktopAppBridge {
  etat(): Promise<BridgeAnswer<DesktopAppState>>;
  /**
   * Fenêtre « Enregistrer sous » (titre facultatif), puis copie de l'APK ; rend le chemin absolu écrit, `null` si
   * l'utilisateur renonce ; `NOT_FOUND` si le programme n'a pas l'APK.
   */
  enregistrer(argument?: { titre?: string }): Promise<BridgeAnswer<string | null>>;
  /** Installation par le câble ; `NOT_FOUND` sans APK, `UNKNOWN` pour un délai dépassé ou une panne. */
  installer(): Promise<BridgeAnswer<DesktopAppInstall>>;
}

/** Un fichier d'activité de la montre recopié sur l'ordinateur, qui attend la page (lot 295). */
export interface DesktopWatchFile {
  nom: string;
  octets: number;
}

/** Un branchement de la montre : son nom vu dans Windows, ses fichiers jamais vus, ou l'erreur de sa lecture (en français). */
export interface DesktopWatchAnnounce {
  id: number;
  montre: string;
  fichiers: DesktopWatchFile[];
  erreur: string | null;
}

/** Ce que traite la page d'un fichier annoncé : vu, gardé en attente, ou rien (« plus tard » : revient au branchement suivant). */
export type DesktopWatchIssue = 'vu' | 'attente' | 'plusTard';

/** Un FIT en attente sur l'ordinateur : le dossier de sa montre, son nom, sa taille. */
export interface DesktopWaitingFit {
  montre: string;
  nom: string;
  octets: number;
}

/** La montre Garmin branchée au PC, lue par la coquille (jamais rien d'écrit sur elle) ; absente d'une coquille plus ancienne. */
export interface DesktopWatchBridge {
  /** La montre branchée (`null` sans montre) et le branchement qui attend la page. */
  etat(): Promise<BridgeAnswer<{ montre: string | null; annonce: DesktopWatchAnnounce | null }>>;
  /** La copie d'un fichier de l'annonce en cours ; `NOT_FOUND` pour un autre. */
  lireOctets(argument: { nom: string }): Promise<BridgeAnswer<Uint8Array>>;
  /** Marque des fichiers de l'annonce en cours ; rend combien l'ont été. Une annonce vidée disparaît (erreur comprise, `noms` vide). */
  marquer(argument: { noms: string[]; issue: DesktopWatchIssue }): Promise<BridgeAnswer<number>>;
  /**
   * La montre relue tout de suite, comme à un branchement (lot 304) : la montre branchée (`null` sans), `inconnu` si
   * Windows n'a pas pu le dire, et l'annonce de cette relecture (`null` : rien de nouveau).
   */
  relire(): Promise<BridgeAnswer<{ montre: string | null; inconnu: boolean; annonce: DesktopWatchAnnounce | null }>>;
  /**
   * « Tout supprimer » (lot 252) : la coquille efface ce qu'elle a gardé de la montre (registre des fichiers vus, copies,
   * FIT en attente et rangés), rien sur la montre.
   */
  oublier(): Promise<BridgeAnswer<null>>;
  /** Les FIT gardés en attente (sorties que le téléphone a enregistrées aussi, lot 296). */
  attente(): Promise<BridgeAnswer<DesktopWaitingFit[]>>;
  /** La copie d'un FIT en attente ; `NOT_FOUND` s'il n'y est plus ou a changé. */
  lireAttente(argument: DesktopWaitingFit): Promise<BridgeAnswer<Uint8Array>>;
  /** Fin de l'attente d'un FIT dont la trace est rangée : gardé à part, jamais effacé, et marqué vu. */
  solder(argument: DesktopWaitingFit): Promise<BridgeAnswer<null>>;
  /** Le rappel reçoit chaque annonce ; rend la fonction qui se désabonne. */
  surAnnonce(rappel: (avis: unknown) => void): () => void;
}

/** Ce que la page a en cours quand on ferme la fenêtre (`RaisonFermeture` de `bureau/fermeture.ts`). */
export interface DesktopCloseReason {
  enCours: 'synchronisation' | 'import';
  /** La session ouverte a aussi des modifications non enregistrées : dites dans la même question. */
  brouillon: boolean;
}

/**
 * Tout ce que la coquille donne à la page. La page et la coquille sont livrées ensemble (la coquille ne sert que la page
 * de son propre emballage) : aucun membre n'est facultatif, il n'y a pas de « coquille plus ancienne » (lot 315). Le seul
 * test qui compte est `desktopBridge()` : un pont (programme Windows) ou `null` (navigateur, téléphone).
 */
export interface DesktopBridge {
  version: string;
  /** La montre branchée au PC (lot 295). */
  montre: DesktopWatchBridge;
  memoire: DesktopMemoryBridge;
  /** Le téléphone, par le Wi-Fi ou par le câble. */
  telephone: DesktopPhoneBridge;
  /** Le sans-fil du PC (lot 250-2). */
  sansFil: DesktopWirelessBridge;
  /** L'application du téléphone emportée (lot 249). */
  application: DesktopAppBridge;
  /**
   * Pose la tâche que la coquille attend avant de fermer sa fenêtre (écritures en attente), échec compris ; elle ferme
   * de toute façon après son propre plafond. Le rappel rend l'échange en cours, que la coquille dit avant de fermer
   * (lot 341) ; `null` : rien à demander.
   */
  surFermeture(rappel: () => Promise<DesktopCloseReason | null>): void;
  /**
   * Écrit une étape de la page dans le journal daté du programme (`journal.txt` de son profil), bornée à 300
   * caractères.
   */
  noter(argument: { texte: string }): Promise<BridgeAnswer<null>>;
}

/** Le pont du programme Windows, `null` ailleurs (navigateur, téléphone). */
export const desktopBridge = (): DesktopBridge | null => {
  if (typeof window === 'undefined') return null;
  const bridge = (window as unknown as { trackerBureau?: Partial<DesktopBridge> }).trackerBureau;
  return typeof bridge === 'object' && bridge !== null && typeof bridge.memoire?.ouvrir === 'function'
    ? (bridge as DesktopBridge)
    : null;
};


/**
 * Programme Windows : `task` (écritures en attente) est attendue avant que la fenêtre se ferme par sa croix ; `reason`,
 * lue une fois la tâche finie, dit l'échange en cours, et la coquille demande alors avant de fermer (lot 341). Sans
 * effet ailleurs. Un appel au démarrage suffit.
 */
export const onDesktopClose = (task: () => Promise<void>, reason: () => DesktopCloseReason | null = () => null): void => {
  const bridge = desktopBridge();
  if (!bridge) return;
  try {
    bridge.surFermeture(() => task().catch(() => undefined).then(reason));
  } catch {
    // Pont refermé : la fenêtre se ferme sans attendre.
  }
};

/** Longueur d'une ligne du journal du programme Windows gardée par la coquille, en caractères. */
export const DESKTOP_JOURNAL_LINE_MAX = 300;

/**
 * Note une étape de la page (attente du téléphone, départ d'une synchronisation, issue) dans le journal daté du
 * programme Windows (`journal.txt` de son profil), pour comprendre après coup ce que l'utilisateur a vu ; rien de
 * personnel n'y va (ni nom de session, ni contenu de fichier). Sans attendre ni jamais échouer : un refus ou un pont
 * refermé perdent la ligne, rien de plus. Sans effet ailleurs. Une ligne vide n'est
 * pas envoyée ; une ligne trop longue est coupée avant l'envoi.
 */
export const noteJournal = (text: string): void => {
  const bridge = desktopBridge();
  if (!bridge) return;
  const line = text.trim();
  if (line === '') return;
  const letters = [...line];
  const texte = letters.length > DESKTOP_JOURNAL_LINE_MAX ? letters.slice(0, DESKTOP_JOURNAL_LINE_MAX).join('') : line;
  try {
    void bridge.noter({ texte }).catch(() => undefined);
  } catch {
    // Pont refermé pendant l'appel : la ligne est perdue.
  }
};
