// Le script Windows PowerShell qui lit la montre Garmin branchée en MTP (un appareil de l'Explorateur, sans lettre de
// lecteur), par l'objet Shell.Application de Windows (lot 295). Recopié et adapté de `montre/montre-mtp.ps1` de
// Gtracker : seules les actions de lecture sont gardées (ni copie d'un programme vers la montre, ni relevé des
// journaux). Rien n'est jamais écrit, déplacé ni supprimé sur la montre : la seule écriture est la recopie d'un fichier
// d'activité vers le dossier de destination, sur l'ordinateur.
//
// Lancé par `montre.ts` en `-EncodedCommand`, ses paramètres passés par l'environnement du processus fils :
//   TRACKER_MONTRE_ACTION       presence | activites | recopier
//   TRACKER_MONTRE_DESTINATION  dossier de destination (recopier)
//   TRACKER_MONTRE_NOMS         noms des fichiers d'activité, séparés par | (recopier)
//   TRACKER_MONTRE_SECONDES     délai de la recopie, en secondes (60 par défaut)
//
// Sortie, une ligne par fait : « MONTRE <nom> » quand une montre MTP est trouvée, « LECTEUR <racine>|<nom> » pour une
// montre vue comme un lecteur amovible (mode « stockage de masse », action presence seulement), « ACTIVITE
// <nom>|<octets>|<date> » par fichier d'activité listé (date lue par la montre, aaaa-mm-jjThh:mm:ss, vide si elle
// manque), « FICHIER <nom> » par fichier recopié, puis une dernière ligne « RESULTAT <mot> <code> <détail> ». Mots et
// codes : PRESENCE, ACTIVITES, AUCUNE_ACTIVITE ou RECOPIE (0), AUCUNE_MONTRE (2), DOSSIER_INTROUVABLE (3), DELAI (4),
// ERREUR (1). Un dossier GARMIN n'est celui d'une montre que s'il porte APPS : un téléphone branché en MTP peut avoir un
// dossier du même nom.
//
// Pièges de Windows PowerShell 5.1 : le script est en ASCII seulement (test) ; la sortie d'une fonction dont on garde le
// résultat est avalée par la variable (pas de `Fin` dans une telle fonction) ; sur un appareil MTP, `Size` vaut 0 (lire
// `System.Size`) et `Name` n'a pas d'extension (lire `System.FileName`) ; la copie du Shell est asynchrone : le fichier
// recopié est guetté jusqu'à ce qu'il ait la taille de l'original.

/** Variables d'environnement lues par le script. */
export const VARIABLES_MONTRE = {
  action: 'TRACKER_MONTRE_ACTION',
  destination: 'TRACKER_MONTRE_DESTINATION',
  noms: 'TRACKER_MONTRE_NOMS',
  secondes: 'TRACKER_MONTRE_SECONDES',
} as const

/** Actions du script : toutes en lecture de la montre. */
export type ActionMontre = 'presence' | 'activites' | 'recopier'

/** Codes de sortie du script, repris dans sa dernière ligne. */
export const CODES_MONTRE = { ok: 0, erreur: 1, aucuneMontre: 2, dossierIntrouvable: 3, delai: 4 } as const

export const SCRIPT_MONTRE = String.raw`$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false

$Action = [string]$env:TRACKER_MONTRE_ACTION
$Destination = [string]$env:TRACKER_MONTRE_DESTINATION
$Noms = [string]$env:TRACKER_MONTRE_NOMS
$Secondes = 60
if ($env:TRACKER_MONTRE_SECONDES -match '^\d+$') { $Secondes = [int]$env:TRACKER_MONTRE_SECONDES }

# Options de CopyHere : ni fenetre de progression (4), ni question (16 : oui a tout), ni fenetre d'erreur (1024).
$OPTIONS_COPIE = 4 + 16 + 1024
# Espace de noms du Shell pour "Ce PC" : lecteurs et appareils portables.
$CE_PC = 17
# Pause entre deux regards sur la copie en cours, en millisecondes.
$PAUSE_MS = 500

function Fin([int]$code, [string]$mot, [string]$detail) {
    Write-Output ('RESULTAT ' + $mot + ' ' + $code + ' ' + $detail)
    exit $code
}

# Le sous-dossier de ce nom (casse indifferente), ou $null.
function SousDossier($dossier, [string]$nom) {
    foreach ($item in $dossier.Items()) {
        if ($item.IsFolder -and ($item.Name -ieq $nom)) { return $item.GetFolder }
    }
    return $null
}

# Un dossier GARMIN n'est celui d'une montre que s'il porte un dossier APPS.
function EstDossierDeMontre($garmin) {
    return (($null -ne $garmin) -and ($null -ne (SousDossier $garmin 'APPS')))
}

# Le dossier GARMIN d'une montre : a la racine de l'appareil, ou sous un premier niveau de stockage au nom variable.
function DossierGarmin($racine) {
    $garmin = SousDossier $racine 'GARMIN'
    if (EstDossierDeMontre $garmin) { return $garmin }
    foreach ($item in $racine.Items()) {
        if ($item.IsFolder) {
            $sous = SousDossier $item.GetFolder 'GARMIN'
            if (EstDossierDeMontre $sous) { return $sous }
        }
    }
    return $null
}

# La premiere montre de "Ce PC" : un appareil hors systeme de fichiers qui porte un dossier GARMIN\APPS ; un appareil
# sans ce dossier est passe, le suivant est regarde. Rend @{ Nom; Garmin } ou $null.
function TrouverMontre($shell) {
    $cePc = $shell.Namespace($CE_PC)
    foreach ($appareil in $cePc.Items()) {
        if ($appareil.IsFileSystem -or (-not $appareil.IsFolder)) { continue }
        try {
            $garmin = DossierGarmin $appareil.GetFolder
        } catch {
            continue
        }
        if ($null -ne $garmin) { return @{ Nom = $appareil.Name; Garmin = $garmin } }
    }
    return $null
}

# Une montre vue comme un lecteur amovible (mode "stockage de masse") : sa racine et son nom, ou $null.
function TrouverLecteur() {
    foreach ($d in [System.IO.DriveInfo]::GetDrives()) {
        try {
            if (($d.DriveType -ne [System.IO.DriveType]::Removable) -or (-not $d.IsReady)) { continue }
            $racine = $d.RootDirectory.FullName
            if (Test-Path -LiteralPath (Join-Path $racine 'GARMIN\APPS') -PathType Container) {
                $nom = [string]$d.VolumeLabel
                if (-not $nom) { $nom = $racine }
                return @{ Racine = $racine; Nom = $nom }
            }
        } catch {
            continue
        }
    }
    return $null
}

# La taille d'un fichier en octets. Sur un appareil MTP la propriete Size vaut 0 : la vraie taille est dans la
# propriete etendue System.Size.
function Taille($item) {
    $t = $item.Size
    if ($t -gt 0) { return [long]$t }
    $e = $item.ExtendedProperty('System.Size')
    if ($null -ne $e) { return [long]$e }
    return [long]0
}

# Le vrai nom du fichier, extension comprise : sur un appareil MTP, Name est le nom affiche, sans son extension.
function NomReel($item) {
    $n = $item.ExtendedProperty('System.FileName')
    if ($n) { return [string]$n }
    return $item.Name
}

# Les fichiers (pas les dossiers) de GARMIN\Activity, ou $null sans ce dossier. Pas de Fin ici : la sortie d'une
# fonction dont on garde le resultat est avalee par la variable, la ligne RESULTAT serait perdue.
function FichiersDActivite($montre) {
    $activity = SousDossier $montre.Garmin 'Activity'
    if ($null -eq $activity) { return $null }
    $trouves = @()
    foreach ($item in $activity.Items()) {
        if (-not $item.IsFolder) { $trouves += $item }
    }
    return ,$trouves
}

function Activites($montre) {
    $trouves = FichiersDActivite $montre
    if ($null -eq $trouves) { Fin 3 'DOSSIER_INTROUVABLE' 'GARMIN\Activity' }
    if ($trouves.Count -eq 0) { Fin 0 'AUCUNE_ACTIVITE' '' }
    foreach ($item in $trouves) {
        $quand = ''
        $d = $item.ExtendedProperty('System.DateModified')
        if ($d -is [DateTime]) { $quand = $d.ToString('yyyy-MM-ddTHH:mm:ss', [System.Globalization.CultureInfo]::InvariantCulture) }
        Write-Output ('ACTIVITE ' + (NomReel $item) + '|' + (Taille $item) + '|' + $quand)
    }
    Fin 0 'ACTIVITES' ([string]$trouves.Count)
}

# Recopie les fichiers d'activite nommes (separes par |) vers le dossier de destination ; la montre n'est que lue.
# Chaque copie est guettee jusqu'a ce que le fichier recopie ait la taille de l'original.
function Recopier($shell, $montre) {
    if ((-not $Destination) -or (-not (Test-Path -LiteralPath $Destination -PathType Container))) { Fin 1 'ERREUR' 'destination introuvable' }
    $voulus = @($Noms -split '\|' | Where-Object { $_ })
    if ($voulus.Count -eq 0) { Fin 1 'ERREUR' 'aucun fichier demande' }
    $trouves = FichiersDActivite $montre
    if ($null -eq $trouves) { Fin 3 'DOSSIER_INTROUVABLE' 'GARMIN\Activity' }
    $cible = $shell.Namespace((Resolve-Path -LiteralPath $Destination).Path)
    $attendus = @()
    foreach ($voulu in $voulus) {
        $item = $null
        foreach ($t in $trouves) { if ((NomReel $t) -ieq $voulu) { $item = $t } }
        if ($null -eq $item) { Fin 3 'DOSSIER_INTROUVABLE' 'fichier absent de GARMIN\Activity' }
        $attendus += @{ Nom = (NomReel $item); Octets = (Taille $item) }
        $cible.CopyHere($item, $OPTIONS_COPIE)
    }
    $limite = (Get-Date).AddSeconds($Secondes)
    while ((Get-Date) -lt $limite) {
        Start-Sleep -Milliseconds $PAUSE_MS
        $complets = 0
        foreach ($a in $attendus) {
            $chemin = Join-Path $Destination $a.Nom
            if ((Test-Path -LiteralPath $chemin -PathType Leaf) -and ((Get-Item -LiteralPath $chemin).Length -eq $a.Octets)) { $complets += 1 }
        }
        if ($complets -eq $attendus.Count) {
            foreach ($a in $attendus) { Write-Output ('FICHIER ' + $a.Nom) }
            Fin 0 'RECOPIE' ([string]$attendus.Count)
        }
    }
    Fin 4 'DELAI' ('fichiers incomplets apres ' + $Secondes + ' s')
}

try {
    if (@('presence', 'activites', 'recopier') -notcontains $Action) { Fin 1 'ERREUR' 'action inconnue' }
    $shell = New-Object -ComObject Shell.Application
    $montre = TrouverMontre $shell
    if ($null -eq $montre) {
        if ($Action -eq 'presence') {
            $lecteur = TrouverLecteur
            if ($null -ne $lecteur) {
                Write-Output ('LECTEUR ' + $lecteur.Racine + '|' + $lecteur.Nom)
                Fin 0 'PRESENCE' ''
            }
        }
        Fin 2 'AUCUNE_MONTRE' ''
    }
    Write-Output ('MONTRE ' + $montre.Nom)
    if ($Action -eq 'presence') { Fin 0 'PRESENCE' '' }
    elseif ($Action -eq 'activites') { Activites $montre }
    else { Recopier $shell $montre }
} catch {
    Fin 1 'ERREUR' $_.Exception.Message
}
`
