import Toybox.ActivityRecording;
import Toybox.FitContributor;
import Toybox.Lang;
import Toybox.Sensor;

// Mouvements du poignet, gardés bruts dans le fichier de la session, sur l'eau seulement (voile, surf) : de quoi mesurer
// le pumping (sa cadence) après coup, dans Tracker. Aucun calcul ici : les réglages d'un pumping lu au poignet ne se
// trouvent que sur de vraies sorties, comparées à la mesure du téléphone sur la poitrine ; un calcul fait sur la montre
// aurait perdu ce qui permet de le corriger.
//
// Chaque seconde, la montre rend un lot de MOUVEMENTS_HZ accélérations par axe, en millièmes de g, posé dans trois champs
// de 25 entiers de 16 bits de chaque point ; un quatrième compte les lots, pour reconnaître un lot écrit deux fois ou
// perdu (les points et les lots battent chacun à leur seconde). 152 octets par point, sur 256 permis par message :
// environ 550 Ko par heure.

const MOUVEMENTS_HZ = 25;
// Identifiants des champs, propres à l'application, jamais réemployés (0 à 2 : résumé de la session, Enregistreur.mc).
const CHAMP_ACCEL_X_ID = 3;
const CHAMP_ACCEL_Y_ID = 4;
const CHAMP_ACCEL_Z_ID = 5;
const CHAMP_ACCEL_LOT_ID = 6;
// Valeur « absente » d'un entier de 16 bits signé d'un fichier FIT.
const ACCEL_ABSENTE = 0x7FFF;
// Bornes d'une accélération gardée : la valeur « absente » n'est jamais une mesure.
const ACCEL_MAX = 32766;

// Un lot ramené à exactement MOUVEMENTS_HZ entiers de 16 bits : complété par des valeurs absentes, le surplus laissé.
function lotDeMouvements(mesures as Array<Number> or Null) as Array<Number> {
    var lot = new [MOUVEMENTS_HZ] as Array<Number>;
    var nombre = mesures != null ? mesures.size() : 0;
    for (var i = 0; i < MOUVEMENTS_HZ; i++) {
        var valeur = ACCEL_ABSENTE;
        if (mesures != null && i < nombre) {
            valeur = mesures[i];
            if (valeur > ACCEL_MAX) {
                valeur = ACCEL_MAX;
            } else if (valeur < -ACCEL_MAX) {
                valeur = -ACCEL_MAX;
            }
        }
        lot[i] = valeur;
    }
    return lot;
}

class Mouvements {

    // Les champs restent tenus ici jusqu'à la fin de la session : un champ que plus rien ne tient n'est pas écrit.
    hidden var _x as FitContributor.Field;
    hidden var _y as FitContributor.Field;
    hidden var _z as FitContributor.Field;
    hidden var _lot as FitContributor.Field;
    hidden var _nombre as Number = 0;
    hidden var _ecoute as Boolean = false;

    // Les champs se créent avant le départ de la session.
    function initialize(session as ActivityRecording.Session) {
        _x = champ(session, "accel_x", CHAMP_ACCEL_X_ID);
        _y = champ(session, "accel_y", CHAMP_ACCEL_Y_ID);
        _z = champ(session, "accel_z", CHAMP_ACCEL_Z_ID);
        _lot = session.createField("accel_lot", CHAMP_ACCEL_LOT_ID, FitContributor.DATA_TYPE_UINT16, {
            :mesgType => FitContributor.MESG_TYPE_RECORD
        });
        poser(null, null, null);
    }

    hidden function champ(session as ActivityRecording.Session, nom as String, id as Number) as FitContributor.Field {
        return session.createField(nom, id, FitContributor.DATA_TYPE_SINT16, {
            :count => MOUVEMENTS_HZ,
            :mesgType => FitContributor.MESG_TYPE_RECORD,
            :units => "mG"
        });
    }

    // Écoute l'accéléromètre ; refusée par la montre, la session continue sans lui.
    function ecouter() as Void {
        if (_ecoute) {
            return;
        }
        try {
            Sensor.registerSensorDataListener(method(:surMouvements), {
                :period => 1,
                :accelerometer => { :enabled => true, :sampleRate => MOUVEMENTS_HZ }
            });
            _ecoute = true;
        } catch (erreur) {
            journalDeMiseAuPoint("accelerometre refuse");
        }
    }

    // Pause ou fin : l'accéléromètre s'éteint.
    function arreter() as Void {
        if (_ecoute) {
            _ecoute = false;
            Sensor.unregisterSensorDataListener();
        }
    }

    function surMouvements(donnees as Sensor.SensorData) as Void {
        var accel = donnees.accelerometerData;
        if (accel != null) {
            _nombre = (_nombre + 1) % 0xFFFF;
            poser(accel.x, accel.y, accel.z);
        }
    }

    hidden function poser(x as Array<Number> or Null, y as Array<Number> or Null, z as Array<Number> or Null) as Void {
        _x.setData(lotDeMouvements(x));
        _y.setData(lotDeMouvements(y));
        _z.setData(lotDeMouvements(z));
        _lot.setData(_nombre);
    }
}

// Les mouvements d'une session, ou null si la montre ne sait pas les donner ou refuse leurs champs.
function mouvementsDe(session as ActivityRecording.Session) as Mouvements or Null {
    if (!(Toybox has :FitContributor) || !(Toybox has :Sensor) || !(Sensor has :registerSensorDataListener)) {
        return null;
    }
    try {
        return new Mouvements(session);
    } catch (erreur) {
        journalDeMiseAuPoint("champs des mouvements refuses");
        return null;
    }
}
