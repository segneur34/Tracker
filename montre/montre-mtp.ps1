# Montre Garmin branchee en MTP (un appareil de l'Explorateur, sans lettre de lecteur) : copie d'un programme dans
# GARMIN\APPS, releve des fichiers de GARMIN\APPS\LOGS, liste et recopie des fichiers d'activite de GARMIN\Activity,
# par l'objet Shell.Application de Windows. Appele par montre.mjs. ASCII seulement, pour Windows PowerShell 5.1.
#
#   -Action copier    -Fichier <chemin du .prg>   [-Secondes N]
#   -Action journaux  -Destination <dossier vide> [-Secondes N]
#   -Action activites
#   -Action recopier  -Destination <dossier> -Noms <nom1|nom2|...> [-Secondes N]
#
# Sortie : une ligne "MONTRE <nom>" quand une montre est trouvee, une ligne "FICHIER <nom>" par fichier recopie, une
# ligne "ACTIVITE <nom>|<octets>|<date>" par fichier d'activite liste (date de modification lue par la montre,
# aaaa-mm-jjThh:mm:ss, vide si elle manque), puis une derniere ligne "RESULTAT <mot> <detail>". Mots et codes : COPIE,
# JOURNAUX, AUCUN_JOURNAL, ACTIVITES, AUCUNE_ACTIVITE ou RECOPIE (0), AUCUNE_MONTRE (2), DOSSIER_INTROUVABLE (3),
# DELAI (4), ERREUR (1). La copie du Shell est asynchrone : le fichier copie est guette jusqu'au delai donne.
# Les fichiers d'activite ne sont que lus : rien n'est ecrit, deplace ni supprime sur la montre.

param(
    [Parameter(Mandatory = $true)][ValidateSet('copier', 'journaux', 'activites', 'recopier')][string]$Action,
    [string]$Fichier,
    [string]$Destination,
    [string]$Noms,
    [int]$Secondes = 60
)

$ErrorActionPreference = 'Stop'

# Options de CopyHere : ni fenetre de progression (4), ni question (16 : oui a tout), ni fenetre d'erreur (1024).
# Un appareil MTP peut les ignorer.
$OPTIONS_COPIE = 4 + 16 + 1024
# Espace de noms du Shell pour "Ce PC" : lecteurs et appareils portables.
$CE_PC = 17
# Pause entre deux regards sur la copie en cours, en millisecondes.
$PAUSE_MS = 500

function Fin([int]$code, [string]$mot, [string]$detail) {
    Write-Output ('RESULTAT ' + $mot + ' ' + $detail)
    exit $code
}

# Le sous-dossier de ce nom (casse indifferente), ou $null.
function SousDossier($dossier, [string]$nom) {
    foreach ($item in $dossier.Items()) {
        if ($item.IsFolder -and ($item.Name -ieq $nom)) { return $item.GetFolder }
    }
    return $null
}

# Le fichier de ce nom, avec ou sans son extension (l'Explorateur peut la cacher), ou $null.
function FichierNomme($dossier, [string]$nom) {
    $sansExtension = [System.IO.Path]::GetFileNameWithoutExtension($nom)
    foreach ($item in $dossier.Items()) {
        if ((-not $item.IsFolder) -and (($item.Name -ieq $nom) -or ($item.Name -ieq $sansExtension))) { return $item }
    }
    return $null
}

# Un dossier GARMIN n'est celui d'une montre que s'il porte un dossier APPS : un telephone branche en MTP peut avoir
# un dossier du meme nom, ou rien ne doit etre copie.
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

# La premiere montre de "Ce PC" : un appareil hors systeme de fichiers (les lecteurs a lettre sont vus par montre.mjs)
# qui porte un dossier GARMIN\APPS ; un appareil sans ce dossier est passe, le suivant est regarde.
# Rend @{ Nom; Garmin } ou $null.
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

# La taille d'un fichier en octets. Sur un appareil MTP la propriete Size vaut 0 : la vraie taille est dans
# la propriete etendue System.Size.
function Taille($item) {
    $t = $item.Size
    if ($t -gt 0) { return [long]$t }
    $e = $item.ExtendedProperty('System.Size')
    if ($null -ne $e) { return [long]$e }
    return [long]0
}

function Copier($montre) {
    if ((-not $Fichier) -or (-not (Test-Path -LiteralPath $Fichier -PathType Leaf))) { Fin 1 'ERREUR' ('programme introuvable : ' + $Fichier) }
    $apps = SousDossier $montre.Garmin 'APPS'
    if ($null -eq $apps) { Fin 3 'DOSSIER_INTROUVABLE' 'GARMIN\APPS' }
    $source = Get-Item -LiteralPath $Fichier
    $apps.CopyHere($source.FullName, $OPTIONS_COPIE)
    $limite = (Get-Date).AddSeconds($Secondes)
    $vu = $null
    while ((Get-Date) -lt $limite) {
        Start-Sleep -Milliseconds $PAUSE_MS
        $vu = FichierNomme $apps $source.Name
        if (($null -ne $vu) -and ((Taille $vu) -eq $source.Length)) { Fin 0 'COPIE' ($source.Name + ' (' + $source.Length + ' octets)') }
    }
    if ($null -ne $vu) { Fin 4 'DELAI' ('fichier vu sur la montre avec ' + (Taille $vu) + ' octets sur ' + $source.Length) }
    Fin 4 'DELAI' ('fichier absent de GARMIN\APPS apres ' + $Secondes + ' s')
}

function Journaux($shell, $montre) {
    $apps = SousDossier $montre.Garmin 'APPS'
    if ($null -eq $apps) { Fin 3 'DOSSIER_INTROUVABLE' 'GARMIN\APPS' }
    $logs = SousDossier $apps 'LOGS'
    if ($null -eq $logs) { Fin 3 'DOSSIER_INTROUVABLE' 'GARMIN\APPS\LOGS' }
    if ((-not $Destination) -or (-not (Test-Path -LiteralPath $Destination -PathType Container))) { Fin 1 'ERREUR' ('dossier de destination introuvable : ' + $Destination) }
    $cible = $shell.Namespace((Resolve-Path -LiteralPath $Destination).Path)
    $items = @()
    $attendu = 0
    foreach ($item in $logs.Items()) {
        if (-not $item.IsFolder) {
            $items += $item
            $attendu += (Taille $item)
        }
    }
    if ($items.Count -eq 0) { Fin 0 'AUCUN_JOURNAL' '' }
    foreach ($item in $items) { $cible.CopyHere($item, $OPTIONS_COPIE) }
    $limite = (Get-Date).AddSeconds($Secondes)
    while ((Get-Date) -lt $limite) {
        Start-Sleep -Milliseconds $PAUSE_MS
        $copies = @(Get-ChildItem -LiteralPath $Destination -File)
        $taille = 0
        foreach ($c in $copies) { $taille += $c.Length }
        if (($copies.Count -ge $items.Count) -and ($taille -ge $attendu)) {
            foreach ($c in $copies) { Write-Output ('FICHIER ' + $c.Name) }
            Fin 0 'JOURNAUX' ([string]$copies.Count)
        }
    }
    Fin 4 'DELAI' ('journaux incomplets apres ' + $Secondes + ' s')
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

# Recopie les fichiers d'activite nommes dans -Noms (separes par |) vers le dossier de destination ; la montre n'est
# que lue. Chaque copie est guettee jusqu'a ce que le fichier recopie ait la taille de l'original.
function Recopier($shell, $montre) {
    if ((-not $Destination) -or (-not (Test-Path -LiteralPath $Destination -PathType Container))) { Fin 1 'ERREUR' ('dossier de destination introuvable : ' + $Destination) }
    $voulus = @($Noms -split '\|' | Where-Object { $_ })
    if ($voulus.Count -eq 0) { Fin 1 'ERREUR' 'aucun fichier demande' }
    $trouves = FichiersDActivite $montre
    if ($null -eq $trouves) { Fin 3 'DOSSIER_INTROUVABLE' 'GARMIN\Activity' }
    $cible =$shell.Namespace((Resolve-Path -LiteralPath $Destination).Path)
    $attendus = @()
    foreach ($voulu in $voulus) {
        $item = $null
        foreach ($t in $trouves) { if ((NomReel $t) -ieq $voulu) { $item = $t } }
        if ($null -eq $item) { Fin 3 'DOSSIER_INTROUVABLE' ('GARMIN\Activity\' + $voulu) }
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
    Fin 4 'DELAI' ('fichiers d''activite incomplets apres ' + $Secondes + ' s')
}

try {
    $shell = New-Object -ComObject Shell.Application
    $montre = TrouverMontre $shell
    if ($null -eq $montre) { Fin 2 'AUCUNE_MONTRE' '' }
    Write-Output ('MONTRE ' + $montre.Nom)
    if ($Action -eq 'copier') { Copier $montre }
    elseif ($Action -eq 'activites') { Activites $montre }
    elseif ($Action -eq 'recopier') { Recopier $shell $montre }
    else { Journaux $shell $montre }
} catch {
    Fin 1 'ERREUR' $_.Exception.Message
}
