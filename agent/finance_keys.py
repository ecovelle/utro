"""The published manifest contains a public wrapping key and a session verifier only."""
import base64,hashlib,os
from pathlib import Path
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.hazmat.primitives import serialization as ser
from history import key, read_history, write_history

def prepare(password,path):
    state=read_history(password,path)
    if 'finance_wrap' not in state:
        if Path('../index.html').exists() and 'name="utro-wrap"' in Path('../index.html').read_text():
            raise RuntimeError('Нет ключа журнала в истории. Сборка приостановлена.')
        k=rsa.generate_private_key(public_exponent=65537,key_size=3072)
        state['finance_wrap']=base64.b64encode(k.private_bytes(ser.Encoding.DER,ser.PrivateFormat.PKCS8,ser.NoEncryption())).decode()
        write_history(state,password,path)
    private=state['finance_wrap']
    k=ser.load_der_private_key(base64.b64decode(private),password=None)
    public=base64.b64encode(k.public_key().public_bytes(ser.Encoding.DER,ser.PublicFormat.SubjectPublicKeyInfo)).decode()
    salt=b'ecovelle-utro-sync-v1-0a61ae64553a4b2f'
    verifier=hashlib.sha256(key(password,salt).hex().encode('ascii')).hexdigest()
    return private,public,verifier,salt.decode()
