#!/usr/bin/env python3
"""
Lecteur Seconde Vie · Dante OS  —  Seconde Vie reader · Dante OS

Ouvre sur ton PC, sans le téléphone, ce que Dante a sauvegardé, avec le mot de passe de ton univers Dante :
  - les données d'une appli dans un instant Seconde Vie  (Seconde-Vie/donnees/<appli>/<…>.dsv)     → un .tar
  - l'archive de ton univers Dante                       (Univers-Dante/dante-univers-<date>.danteb) → un .zip
Tout se passe sur ton PC : rien ne part sur Internet.

Format (ouvert) : « DSV1 » + sel (16 o) + préfixe (8 o), puis des morceaux [drapeau 0/1][longueur sur 4 o][AES-256-GCM]
(nonce = préfixe + numéro du morceau, le drapeau en données associées, 1 = dernier morceau, 1 Mo de clair au plus).
Clé : PBKDF2-HMAC-SHA256 du mot de passe, 200 000 tours. Dedans : un tar compressé en gzip (données d'une appli) ou un
zip (l'univers, dont le fichier commence par « DANTEB2 »).
"""
import getpass
import hashlib
import io
import locale
import os
import struct
import sys
import tarfile
import zipfile
import zlib


def _fr():
    for v in ("LC_ALL", "LC_MESSAGES", "LANG"):
        x = os.environ.get(v)
        if x:
            return x.lower().startswith("fr")
    try:  # Windows : pas de LANG, la langue vient du système (« French_France »)
        return (locale.getlocale()[0] or "").lower().startswith("fr")
    except Exception:
        return False


FR = _fr()
for _s in (sys.stdout, sys.stderr):  # une console Windows en cp1252 ne doit pas planter sur « ✓ » ou un accent
    try:
        _s.reconfigure(errors="replace")
    except Exception:
        pass


def t(fr, en):
    return fr if FR else en


USAGE = t("""Lecteur Seconde Vie · Dante OS

  python3 seconde-vie-lire.py FICHIER           liste ce qu'il y a dedans
  python3 seconde-vie-lire.py FICHIER SORTIE    l'écrit en clair (un .tar pour une appli, un .zip pour l'univers)

  FICHIER : Seconde-Vie/donnees/<appli>/<…>.dsv  ou  Univers-Dante/dante-univers-<date>.danteb
  Windows : py seconde-vie-lire.py …
  Le mot de passe demandé est celui de ton univers Dante. Rien ne part sur Internet.""",
          """Seconde Vie reader · Dante OS

  python3 seconde-vie-lire.py FILE              lists what's inside
  python3 seconde-vie-lire.py FILE OUTPUT       writes it in the clear (a .tar for an app, a .zip for the universe)

  FILE: Seconde-Vie/donnees/<app>/<…>.dsv  or  Univers-Dante/dante-univers-<date>.danteb
  Windows: py seconde-vie-lire.py …
  The password asked for is your Dante universe password. Nothing goes to the Internet.""")

try:
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
except ImportError:
    sys.exit(t("Il manque le paquet Python « cryptography » :\n  pip install cryptography\n  (Debian / Ubuntu : sudo apt install python3-cryptography)",
               "The Python package \"cryptography\" is missing:\n  pip install cryptography\n  (Debian / Ubuntu: sudo apt install python3-cryptography)"))

MAGIC = b"DSV1"
CHUNK = 1 << 20


class Abime(Exception):
    """Un fichier qu'on ne peut pas lire : le message est pour la personne, pas pour un développeur."""


def dechiffre(f, mot_de_passe):
    """Rend les morceaux en clair, un par un (jamais tout le fichier en mémoire)."""
    debut = f.read(7)
    if debut == b"DANTEB1":
        raise Abime(t("Archive de l'univers à l'ancien format (DANTEB1) : elle se relit seulement dans Dante.",
                      "Universe archive in the old format (DANTEB1): only Dante can read it."))
    if debut != b"DANTEB2":  # un .dsv commence directement par « DSV1 »
        f.seek(0)
    tete = f.read(28)
    if len(tete) != 28 or tete[:4] != MAGIC:
        raise Abime(t("Ce n'est pas une sauvegarde Seconde Vie (.dsv) ni une archive de l'univers (.danteb).",
                      "This is not a Seconde Vie backup (.dsv) nor a universe archive (.danteb)."))
    sel, prefixe = tete[4:20], tete[20:28]
    cle = AESGCM(hashlib.pbkdf2_hmac("sha256", mot_de_passe.encode(), sel, 200_000, 32))
    n = 0
    while True:
        b = f.read(1)
        if not b:
            raise Abime(t("Le fichier est coupé avant la fin (copie pas finie ?).", "The file is cut short (unfinished copy?)."))
        drapeau = b[0]
        lg = f.read(4)
        longueur = struct.unpack(">I", lg)[0] if len(lg) == 4 else 0
        if drapeau not in (0, 1) or longueur < 16 or longueur > CHUNK + 16:
            raise Abime(t("Le fichier est abîmé.", "The file is damaged."))
        bloc = f.read(longueur)
        if len(bloc) != longueur:
            raise Abime(t("Le fichier est coupé avant la fin (copie pas finie ?).", "The file is cut short (unfinished copy?)."))
        try:
            yield cle.decrypt(prefixe + struct.pack(">I", n), bloc, bytes([drapeau]))
        except Exception:
            raise Abime(t("Mauvais mot de passe, ou fichier abîmé." if n == 0 else "Le fichier est abîmé.",
                          "Wrong password, or damaged file." if n == 0 else "The file is damaged."))
        n += 1
        if drapeau == 1:
            if f.read(1):
                raise Abime(t("Le fichier est abîmé (des données après la fin).", "The file is damaged (data after the end)."))
            return


class Flux(io.RawIOBase):
    """Les morceaux en clair, vus comme un fichier qu'on lit d'un bout à l'autre (pour tarfile)."""

    def __init__(self, morceaux):
        self.it, self.buf, self.pos = morceaux, b"", 0

    def readable(self):
        return True

    def readinto(self, b):
        while self.pos >= len(self.buf):
            try:
                self.buf, self.pos = next(self.it), 0
            except StopIteration:
                return 0
        n = min(len(b), len(self.buf) - self.pos)
        b[:n] = self.buf[self.pos:self.pos + n]
        self.pos += n
        return n


def taille(n):
    for u in (t("o", "B"), t("Ko", "KB"), t("Mo", "MB")):
        if n < 1024:
            return f"{n} {u}" if u in ("o", "B") else f"{n:.1f} {u}".replace(".", "," if FR else ".")
        n /= 1024
    return f"{n:.1f} {t('Go', 'GB')}".replace(".", "," if FR else ".")


def ecrit_gzip(morceaux, o):
    """Décompresse le gzip au fil des morceaux, droit dans le fichier de sortie."""
    d = zlib.decompressobj(16 + zlib.MAX_WBITS)
    total = 0
    for m in morceaux:
        while m:
            x = d.decompress(m)
            o.write(x); total += len(x)
            m = b""
            if d.eof and d.unused_data:  # un gzip en plusieurs membres
                m, d = d.unused_data, zlib.decompressobj(16 + zlib.MAX_WBITS)
    x = d.flush()
    o.write(x); total += len(x)
    if not d.eof:
        raise Abime(t("Le contenu est coupé avant la fin.", "The content is cut short."))
    return total


def main():
    args = sys.argv[1:]
    if len(args) not in (1, 2) or args[0] in ("-h", "--help", "/?"):
        print(USAGE)
        sys.exit(0 if args[:1] in (["-h"], ["--help"], ["/?"]) else 2)
    src, out = args[0], (args[1] if len(args) == 2 else None)
    if not os.path.isfile(src):
        sys.exit(t(f"Fichier introuvable : {src}", f"File not found: {src}"))
    if out and os.path.exists(out):
        sys.exit(t(f"{out} existe déjà : choisis un autre nom (rien n'est écrasé).", f"{out} already exists: pick another name (nothing is overwritten)."))
    mdp = getpass.getpass(t("Mot de passe de ton univers Dante : ", "Your Dante universe password: "))
    part = out + ".part" if out else None
    try:
        with open(src, "rb") as f:
            morceaux = dechiffre(f, mdp)
            premier = next(morceaux)  # le mot de passe est vérifié ici, avant d'écrire quoi que ce soit

            def tous():
                yield premier
                yield from morceaux

            if premier[:4] == b"PK\x03\x04":  # l'univers Dante : un zip (quelques Mo)
                clair = b"".join(tous())
                if out:
                    with open(part, "wb") as o:
                        o.write(clair)
                    os.replace(part, out)
                    print(t(f"✓ Écrit : {out} (zip, {taille(len(clair))})", f"✓ Written: {out} (zip, {taille(len(clair))})"))
                    return
                with zipfile.ZipFile(io.BytesIO(clair)) as z:
                    infos = z.infolist()
                    for i in infos[:60]:
                        print("  " + i.filename, f"({taille(i.file_size)})")
                    if len(infos) > 60:
                        print(t(f"  … et {len(infos) - 60} de plus", f"  … and {len(infos) - 60} more"))
                    print(t(f"Univers Dante : {len(infos)} fichiers, {taille(sum(i.file_size for i in infos))}",
                            f"Dante universe: {len(infos)} files, {taille(sum(i.file_size for i in infos))}"))
                return
            if out:  # les données d'une appli : un tar.gz, possiblement de plusieurs Go
                with open(part, "wb") as o:
                    n = ecrit_gzip(tous(), o)
                os.replace(part, out)
                print(t(f"✓ Écrit : {out} (tar, {taille(n)})", f"✓ Written: {out} (tar, {taille(n)})"))
                return
            n, total = 0, 0
            with tarfile.open(fileobj=io.BufferedReader(Flux(tous()), CHUNK), mode="r|gz") as tf:
                for m in tf:
                    if n < 60:
                        print(("d " if m.isdir() else "  ") + m.name, "" if m.isdir() else f"({taille(m.size)})")
                    n += 1
                    total += m.size
            if n > 60:
                print(t(f"  … et {n - 60} de plus", f"  … and {n - 60} more"))
            print(t(f"{n} éléments, {taille(total)}", f"{n} items, {taille(total)}"))
    except Abime as e:
        sys.exit("✗ " + str(e))
    except (tarfile.TarError, zlib.error, EOFError, OSError, zipfile.BadZipFile) as e:
        sys.exit(t(f"✗ Lecture impossible : {e}", f"✗ Can't read it: {e}"))
    except KeyboardInterrupt:
        sys.exit(1)
    finally:
        if part and os.path.exists(part):
            os.remove(part)


if __name__ == "__main__":
    main()
