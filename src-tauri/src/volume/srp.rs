// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

//! Apple GSA SRP-6a (RFC 5054 2048-bit, SHA-256) used by icloud.com.

use num_bigint::BigUint;
use num_traits::Zero;
use pbkdf2::pbkdf2_hmac;
use sha2::{Digest, Sha256};

const N_HEX: &str = "\
AC6BDB41324A9A9BF166DE5E1389582FAF72B6651987EE07FC3192943DB56050\
A37329CBB4A099ED8193E0757767A13DD52312AB4B03310D\
CD7F48A9DA04FD50E8083969EDB767B0CF6095179A163AB3661A05FBD5FAAAE8\
2918A9962F0B93B855F97993EC975EEAA80D740ADBF4FF747359D041D5C33EA7\
1D281E446B14773BCA97B43A23FB801676BD207A436C6481F1D2B9078717461A\
5B9D32E688F87748544523B524B0D57D5EA77A2775D2ECFA032CFBDBF52FB378\
6160279004E57AE6AF874E7303CE53299CCC041C7BC308D82A5698F3A8D0C382\
71AE35F8E9DBFBB694B5C803D89F7AE435DE236D525F54759B65E372FCD68EF2\
0FA7111F9E4AFF73";

const PAD: usize = 256;

pub struct SrpClient {
    a: BigUint,
    a_pub: BigUint,
}

pub struct SrpProof {
    pub m1: Vec<u8>,
    pub m2: Vec<u8>,
}

impl SrpClient {
    pub fn start() -> Result<Self, String> {
        let n = modulus();
        let g = BigUint::from(2u32);
        let a = random_scalar(&n)?;
        let a_pub = g.modpow(&a, &n);
        Ok(Self { a, a_pub })
    }

    pub fn public_a(&self) -> Vec<u8> {
        pad(&self.a_pub)
    }

    pub fn prove(
        &self,
        account: &str,
        password: &str,
        salt: &[u8],
        iterations: u32,
        protocol: &str,
        b_bytes: &[u8],
    ) -> Result<SrpProof, String> {
        let n = modulus();
        let g = BigUint::from(2u32);
        let b_pub = BigUint::from_bytes_be(b_bytes);
        if b_pub.is_zero() || &b_pub % &n == BigUint::zero() {
            return Err("invalid SRP server public value".into());
        }
        let derived = derive_password(password, salt, iterations, protocol)?;
        let mut x_in = Vec::with_capacity(1 + derived.len());
        x_in.push(b':');
        x_in.extend_from_slice(&derived);
        let inner = sha256(&x_in);
        let mut x_full = Vec::with_capacity(salt.len() + inner.len());
        x_full.extend_from_slice(salt);
        x_full.extend_from_slice(&inner);
        let x = BigUint::from_bytes_be(&sha256(&x_full));

        let a_pad = pad(&self.a_pub);
        let b_pad = pad_bytes(b_bytes);
        let mut u_in = Vec::with_capacity(PAD * 2);
        u_in.extend_from_slice(&a_pad);
        u_in.extend_from_slice(&b_pad);
        let u = BigUint::from_bytes_be(&sha256(&u_in));

        let mut k_in = Vec::with_capacity(PAD * 2);
        k_in.extend_from_slice(&pad(&n));
        k_in.extend_from_slice(&pad(&g));
        let k = BigUint::from_bytes_be(&sha256(&k_in));

        let gx = g.modpow(&x, &n);
        let kgx = (k * gx) % &n;
        let base = if b_pub >= kgx {
            (&b_pub - &kgx) % &n
        } else {
            (&n - ((&kgx - &b_pub) % &n)) % &n
        };
        let exp = &self.a + &u * &x;
        let s = base.modpow(&exp, &n);
        let k_sess = sha256(&pad(&s));

        let h_n = sha256(&pad(&n));
        let h_g = sha256(&pad(&g));
        let mut xor = [0u8; 32];
        for i in 0..32 {
            xor[i] = h_n[i] ^ h_g[i];
        }
        let h_i = sha256(account.to_ascii_lowercase().as_bytes());
        let mut m1_in = Vec::new();
        m1_in.extend_from_slice(&xor);
        m1_in.extend_from_slice(&h_i);
        m1_in.extend_from_slice(salt);
        m1_in.extend_from_slice(&a_pad);
        m1_in.extend_from_slice(b_bytes);
        m1_in.extend_from_slice(&k_sess);
        let m1 = sha256(&m1_in).to_vec();

        let mut m2_in = Vec::new();
        m2_in.extend_from_slice(&a_pad);
        m2_in.extend_from_slice(&m1);
        m2_in.extend_from_slice(&k_sess);
        let m2 = sha256(&m2_in).to_vec();
        Ok(SrpProof { m1, m2 })
    }
}

fn derive_password(password: &str, salt: &[u8], iterations: u32, protocol: &str) -> Result<Vec<u8>, String> {
    let hash = sha256(password.as_bytes());
    let material: Vec<u8> = match protocol {
        "s2k_fo" => hex::encode(hash).into_bytes(),
        "s2k" => hash.to_vec(),
        other => return Err(format!("unsupported SRP protocol {other}")),
    };
    let mut out = [0u8; 32];
    pbkdf2_hmac::<Sha256>(&material, salt, iterations, &mut out);
    Ok(out.to_vec())
}

fn modulus() -> BigUint {
    BigUint::parse_bytes(N_HEX.as_bytes(), 16).expect("SRP modulus")
}

fn sha256(data: &[u8]) -> [u8; 32] {
    let mut h = Sha256::new();
    h.update(data);
    h.finalize().into()
}

fn pad(n: &BigUint) -> Vec<u8> {
    pad_bytes(&n.to_bytes_be())
}

fn pad_bytes(raw: &[u8]) -> Vec<u8> {
    if raw.len() >= PAD {
        return raw[raw.len() - PAD..].to_vec();
    }
    let mut out = vec![0u8; PAD - raw.len()];
    out.extend_from_slice(raw);
    out
}

fn random_scalar(n: &BigUint) -> Result<BigUint, String> {
    for _ in 0..8 {
        let mut buf = [0u8; 32];
        fill_random(&mut buf)?;
        let v = BigUint::from_bytes_be(&buf);
        if !v.is_zero() && &v < n {
            return Ok(v);
        }
    }
    Err("failed to generate SRP private value".into())
}

fn fill_random(buf: &mut [u8]) -> Result<(), String> {
    use std::io::Read;
    let mut fh = std::fs::File::open("/dev/urandom").map_err(|e| e.to_string())?;
    fh.read_exact(buf).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn public_a_is_padded() {
        let c = SrpClient::start().unwrap();
        assert_eq!(c.public_a().len(), 256);
    }

    #[test]
    fn proof_lengths() {
        let c = SrpClient::start().unwrap();
        let salt = [7u8; 16];
        let b = pad(&BigUint::from(9u32));
        let proof = c.prove("User@Example.com", "secret", &salt, 2, "s2k", &b).unwrap();
        assert_eq!(proof.m1.len(), 32);
        assert_eq!(proof.m2.len(), 32);
    }
}
