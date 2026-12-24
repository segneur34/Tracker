# Capture de la fenetre du simulateur Connect IQ (simulator.exe) dans un fichier PNG, par la fonction PrintWindow de
# Windows : elle rend la fenetre meme masquee ou recouverte ; une fenetre reduite est d'abord rouverte sans prendre la
# main. Appele par montre.mjs. ASCII seulement, pour Windows PowerShell 5.1.
#
#   -Sortie <chemin du .png> [-Zone x,y,largeur,hauteur] [-Fenetre <chemin du .png>] [-Modele <image du modele>]
#
# -Zone : l'ecran de la montre dans la fenetre (lu par montre.mjs dans le simulator.json du modele) ; l'image ecrite
# dans -Sortie y est rognee si la zone tient dans la fenetre, sinon c'est la fenetre entiere. -Fenetre : la fenetre
# entiere en plus, telle quelle. -Modele : l'image du modele (son .png dans le dossier du modele) ; le tour de l'ecran
# dans la fenetre doit la reprendre, sinon le simulateur montre encore un autre modele.
#
# Sortie : une ligne "FENETRE <largeur>x<hauteur>" quand la fenetre est trouvee, "ROGNEE <zone>" ou "ENTIERE <raison>",
# "MODELE <concordants>/<compares>" ou "MODELE non verifie : <raison>", puis une derniere ligne "RESULTAT <mot>
# <detail>". Mots et codes : CAPTURE (0), AUCUN_SIMULATEUR (2), AUCUNE_FENETRE (3), IMAGE_UNIE (4 : presque rien ne
# s'ecarte de la couleur dominante de l'ecran, rien n'y est dessine), AUTRE_MODELE (5, detail : points concordants sur
# points compares), ERREUR (1) ; aucun fichier n'est ecrit sauf pour CAPTURE. Detail de CAPTURE et d'IMAGE_UNIE :
# "<largeur>x<hauteur> <pixels dessines>/<pixels de l'ellipse>" pour l'image ecrite ou jugee.

param(
    [Parameter(Mandatory = $true)][string]$Sortie,
    [string]$Zone,
    [string]$Fenetre,
    [string]$Modele
)

$ErrorActionPreference = 'Stop'
# Les noms de variables de PowerShell ignorent la casse : aucune variable du script ne doit s'appeler comme un
# parametre ($Sortie, $Zone, $Fenetre, $Modele), sous peine d'etre convertie en texte.

# PrintWindow : zone cliente seulement (1), et rendu complet des contenus composes par la carte graphique (2).
$PW_ZONE_CLIENTE_RENDU_COMPLET = 1 + 2
# ShowWindow : rouvrir une fenetre reduite sans l'activer.
$SW_SHOWNOACTIVATE = 4
# Pause apres avoir rouvert une fenetre reduite, le temps qu'elle se redessine, en millisecondes.
$PAUSE_REOUVERTURE_MS = 500

Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

public static class FenetreCapture {
    [StructLayout(LayoutKind.Sequential)]
    public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }

    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc proc, IntPtr lParam);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
    [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr hWnd, uint cmd);
    [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr hWnd, out RECT rect);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int cmd);
    [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr hWnd, IntPtr hdc, uint flags);

    // GetWindow : le proprietaire d'une fenetre.
    const uint GW_OWNER = 4;

    // La fenetre de premier niveau, sans proprietaire, de plus grande zone cliente parmi celles du processus : la
    // fenetre principale du simulateur, meme masquee (MainWindowHandle vaut alors zero).
    public static IntPtr FenetrePrincipale(uint pidVoulu) {
        IntPtr meilleure = IntPtr.Zero;
        long surface = -1;
        EnumWindows(delegate (IntPtr h, IntPtr l) {
            uint pid;
            GetWindowThreadProcessId(h, out pid);
            if (pid != pidVoulu) return true;
            if (GetWindow(h, GW_OWNER) != IntPtr.Zero) return true;
            RECT r;
            if (!GetClientRect(h, out r)) return true;
            long s = (long)(r.Right - r.Left) * (long)(r.Bottom - r.Top);
            if (s > surface) { surface = s; meilleure = h; }
            return true;
        }, IntPtr.Zero);
        return meilleure;
    }

    // Les pixels de l'ellipse inscrite a l'image (un ecran rond y tient entier, les coins de la lunette en sont
    // exclus) : { nombre de pixels de l'ellipse, nombre de pixels qui s'ecartent de sa couleur dominante de plus de
    // ecart sur l'un des trois canaux }. Le simulateur laisse transparaitre en tres sombre le cadran de l'image du
    // modele sous l'ecran de l'application : un simple compte des couleurs ne dirait pas un ecran reste vide.
    public static int[] PixelsDessines(Bitmap image, int ecart) {
        int l = image.Width, h = image.Height;
        BitmapData d = image.LockBits(new Rectangle(0, 0, l, h), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
        int ligne = d.Stride / 4;
        int[] pixels = new int[ligne * h];
        Marshal.Copy(d.Scan0, pixels, 0, pixels.Length);
        image.UnlockBits(d);
        double cx = (l - 1) / 2.0, cy = (h - 1) / 2.0, rx = l / 2.0, ry = h / 2.0;
        List<int> dedans = new List<int>();
        Dictionary<int, int> comptes = new Dictionary<int, int>();
        for (int y = 0; y < h; y++) {
            for (int x = 0; x < l; x++) {
                double u = (x - cx) / rx, v = (y - cy) / ry;
                if (u * u + v * v > 1.0) continue;
                int p = pixels[y * ligne + x];
                dedans.Add(p);
                int n;
                comptes.TryGetValue(p, out n);
                comptes[p] = n + 1;
            }
        }
        int dominante = 0, max = -1;
        foreach (KeyValuePair<int, int> c in comptes) {
            if (c.Value > max) { max = c.Value; dominante = c.Key; }
        }
        int dessines = 0;
        foreach (int p in dedans) {
            int dr = Math.Abs(((p >> 16) & 255) - ((dominante >> 16) & 255));
            int dv = Math.Abs(((p >> 8) & 255) - ((dominante >> 8) & 255));
            int db = Math.Abs((p & 255) - (dominante & 255));
            if (Math.Max(dr, Math.Max(dv, db)) > ecart) dessines++;
        }
        return new int[] { dedans.Count, dessines };
    }

    // Le simulateur montre-t-il bien ce modele ? Il dessine l'image du modele en haut a gauche de sa fenetre, a
    // l'echelle 1 : sur un cadre trace a marge pixels autour de l'ecran, un point tous les pas pixels, la fenetre doit
    // reprendre les pixels opaques de l'image, a ecart pres par canal. Rend { points compares, points concordants }.
    public static int[] Concordance(Bitmap fenetre, Bitmap modele, Rectangle ecran, int marge, int pas, int ecart) {
        Rectangle cadre = Rectangle.Inflate(ecran, marge, marge);
        List<Point> points = new List<Point>();
        for (int x = cadre.Left; x <= cadre.Right; x += pas) { points.Add(new Point(x, cadre.Top)); points.Add(new Point(x, cadre.Bottom)); }
        for (int y = cadre.Top; y <= cadre.Bottom; y += pas) { points.Add(new Point(cadre.Left, y)); points.Add(new Point(cadre.Right, y)); }
        int compares = 0, concordants = 0;
        foreach (Point p in points) {
            if (p.X < 0 || p.Y < 0 || p.X >= modele.Width || p.Y >= modele.Height || p.X >= fenetre.Width || p.Y >= fenetre.Height) continue;
            Color m = modele.GetPixel(p.X, p.Y);
            if (m.A != 255) continue;
            Color f = fenetre.GetPixel(p.X, p.Y);
            compares++;
            if (Math.Abs(m.R - f.R) <= ecart && Math.Abs(m.G - f.G) <= ecart && Math.Abs(m.B - f.B) <= ecart) concordants++;
        }
        return new int[] { compares, concordants };
    }
}
'@

# Ecart a la couleur dominante, sur 255 par canal, au-dela duquel un pixel compte comme dessine : au-dessus du cadran
# qui transparait sous l'ecran (quelques dizaines au plus), bien au-dessous d'un texte ou d'un trait.
$ECART_DESSINE = 64
# Nombre minimal de pixels dessines pour qu'un ecran ne soit pas juge uni.
$MIN_PIXELS_DESSINES = 20
# Controle du modele montre : cadre a MARGE_CADRE pixels autour de l'ecran, un point tous les PAS_CADRE pixels, ecart
# tolere par canal (l'image du modele peut etre en 16 bits par canal), part minimale de points concordants, et nombre
# minimal de points compares pour que le controle vaille.
$MARGE_CADRE = 6
$PAS_CADRE = 3
$ECART_CADRE = 32
$PART_CONCORDANTE = 0.8
$MIN_POINTS_CADRE = 20

function Fin([int]$code, [string]$mot, [string]$detail) {
    Write-Output ('RESULTAT ' + $mot + ' ' + $detail)
    exit $code
}

# Cree le dossier d'un fichier s'il manque.
function DossierDe([string]$chemin) {
    $dossier = [System.IO.Path]::GetDirectoryName($chemin)
    if ($dossier -and (-not (Test-Path -LiteralPath $dossier))) { [void](New-Item -ItemType Directory -Path $dossier) }
}

# La zone "x,y,largeur,hauteur" en rectangle si elle tient dans l'image ; sinon une phrase qui dit pourquoi.
function LireZone([string]$texte, [int]$largeur, [int]$hauteur) {
    $parts = $texte.Split(',')
    if ($parts.Count -ne 4) { return 'zone illisible : ' + $texte }
    $n = @()
    foreach ($p in $parts) {
        $v = 0
        if (-not [int]::TryParse($p.Trim(), [ref]$v)) { return 'zone illisible : ' + $texte }
        $n += $v
    }
    if (($n[0] -lt 0) -or ($n[1] -lt 0) -or ($n[2] -le 0) -or ($n[3] -le 0) -or (($n[0] + $n[2]) -gt $largeur) -or (($n[1] + $n[3]) -gt $hauteur)) {
        return ('zone ' + $texte + ' hors de la fenetre ' + $largeur + 'x' + $hauteur)
    }
    return New-Object System.Drawing.Rectangle($n[0], $n[1], $n[2], $n[3])
}

# Le simulateur montre-t-il le modele de -Modele ? Ecrit "MODELE <concordants>/<compares>" ou "MODELE non verifie :
# <raison>", ou finit sur AUTRE_MODELE : fenetre plus petite que l'image du modele (elle ne peut pas la montrer
# entiere), ou tour de l'ecran qui ne la reprend pas. $ecran : la zone de l'ecran dans la fenetre, ou $null.
function ControlerModele($entiere, $ecran) {
    if (-not $Modele) { Write-Output 'MODELE non verifie : aucune image du modele donnee'; return }
    if (-not (Test-Path -LiteralPath $Modele -PathType Leaf)) { Write-Output ('MODELE non verifie : image absente ' + $Modele); return }
    $reference = New-Object System.Drawing.Bitmap($Modele)
    try {
        if (($entiere.Width -lt $reference.Width) -or ($entiere.Height -lt $reference.Height)) {
            Fin 5 'AUTRE_MODELE' ('fenetre ' + $entiere.Width + 'x' + $entiere.Height + ' plus petite que l''image du modele ' + $reference.Width + 'x' + $reference.Height)
        }
        if ($null -eq $ecran) { Write-Output 'MODELE non verifie : ecran non situe dans la fenetre'; return }
        $cadre = [FenetreCapture]::Concordance($entiere, $reference, $ecran, $MARGE_CADRE, $PAS_CADRE, $ECART_CADRE)
    } finally {
        $reference.Dispose()
    }
    $part = [string]$cadre[1] + '/' + $cadre[0]
    if ($cadre[0] -lt $MIN_POINTS_CADRE) { Write-Output ('MODELE non verifie : trop peu de points opaques autour de l''ecran (' + $part + ')'); return }
    if ($cadre[1] -lt ($PART_CONCORDANTE * $cadre[0])) { Fin 5 'AUTRE_MODELE' ('tour de l''ecran ' + $part + ' points concordants') }
    Write-Output ('MODELE ' + $part)
}

try {
    # Les tailles lues et l'image rendue sont alors en vrais pixels, quelle que soit la mise a l'echelle de l'ecran.
    [void][FenetreCapture]::SetProcessDPIAware()
    $processus = @(Get-Process -Name 'simulator' -ErrorAction SilentlyContinue)
    if ($processus.Count -eq 0) { Fin 2 'AUCUN_SIMULATEUR' '' }
    $poignee = [IntPtr]::Zero
    foreach ($p in $processus) {
        $poignee = [FenetreCapture]::FenetrePrincipale([uint32]$p.Id)
        if ($poignee -ne [IntPtr]::Zero) { break }
    }
    if ($poignee -eq [IntPtr]::Zero) { Fin 3 'AUCUNE_FENETRE' '' }
    if ([FenetreCapture]::IsIconic($poignee)) {
        [void][FenetreCapture]::ShowWindow($poignee, $SW_SHOWNOACTIVATE)
        Start-Sleep -Milliseconds $PAUSE_REOUVERTURE_MS
    }
    $rect = New-Object FenetreCapture+RECT
    [void][FenetreCapture]::GetClientRect($poignee, [ref]$rect)
    $largeur = $rect.Right - $rect.Left
    $hauteur = $rect.Bottom - $rect.Top
    if (($largeur -le 0) -or ($hauteur -le 0)) { Fin 3 'AUCUNE_FENETRE' ('zone cliente vide (' + $largeur + 'x' + $hauteur + ')') }
    Write-Output ('FENETRE ' + $largeur + 'x' + $hauteur)

    $entiere = New-Object System.Drawing.Bitmap($largeur, $hauteur, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $dessin = [System.Drawing.Graphics]::FromImage($entiere)
    $hdc = $dessin.GetHdc()
    $rendu = [FenetreCapture]::PrintWindow($poignee, $hdc, $PW_ZONE_CLIENTE_RENDU_COMPLET)
    $dessin.ReleaseHdc($hdc)
    $dessin.Dispose()
    if (-not $rendu) { Fin 1 'ERREUR' 'PrintWindow a refuse la fenetre' }

    $image = $entiere
    $ecran = $null
    if ($Zone) {
        $lu = LireZone $Zone $largeur $hauteur
        if ($lu -is [System.Drawing.Rectangle]) {
            $ecran = $lu
            $image = $entiere.Clone($ecran, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
            Write-Output ('ROGNEE ' + $Zone)
        } else {
            Write-Output ('ENTIERE ' + $lu)
        }
    } else {
        Write-Output 'ENTIERE aucune zone donnee'
    }

    ControlerModele $entiere $ecran

    $compte = [FenetreCapture]::PixelsDessines($image, $ECART_DESSINE)
    $mesure = [string]$image.Width + 'x' + $image.Height + ' ' + $compte[1] + '/' + $compte[0]
    if ($compte[1] -lt $MIN_PIXELS_DESSINES) { Fin 4 'IMAGE_UNIE' $mesure }
    DossierDe $Sortie
    $image.Save($Sortie, [System.Drawing.Imaging.ImageFormat]::Png)
    if ($Fenetre) {
        DossierDe $Fenetre
        $entiere.Save($Fenetre, [System.Drawing.Imaging.ImageFormat]::Png)
    }
    Fin 0 'CAPTURE' $mesure
} catch {
    Fin 1 'ERREUR' $_.Exception.Message
}
