"""Seal a verified initial journal for the published page. Only emit ciphertext."""
import base64, gzip, json, os, re, sys
from pathlib import Path
from cryptography.hazmat.primitives.asymmetric import padding
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

def seal(page, data):
    public = re.search(r'<meta name="utro-wrap" content="([A-Za-z0-9+/=]+)">',page)
    if not public:
        raise ValueError('Missing release public key')
    pub = serialization.load_der_public_key(base64.b64decode(public[1]))
    revision = data['revision']
    key,iv = AESGCM.generate_key(bit_length=256),os.urandom(12)
    zipped=gzip.compress(json.dumps(data,ensure_ascii=False,separators=(',',':')).encode(),mtime=0)
    ct=AESGCM(key).encrypt(iv,zipped,f'utro-ledger-v1:{revision}'.encode())
    wrapped=pub.encrypt(key,padding.OAEP(mgf=padding.MGF1(hashes.SHA256()),algorithm=hashes.SHA256(),label=None))
    enc=lambda x:base64.b64encode(x).decode()
    return dict(revision=revision,wrapped=enc(wrapped),iv=enc(iv),ct=enc(ct))
if __name__=='__main__':
    print(json.dumps(seal(Path(sys.argv[1]).read_text(),json.loads(Path(sys.argv[2]).read_text())),separators=(',',':')))
