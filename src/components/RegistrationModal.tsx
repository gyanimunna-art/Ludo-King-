import React, { useState } from 'react';
import { soundManager } from '../utils/soundManager';

interface RegistrationModalProps {
  initialName?: string;
  generatedId: string;
  onCompleteRegistration: (details: {
    name: string;
    phone: string;
    age: number;
  }) => Promise<void>;
}

export const RegistrationModal: React.FC<RegistrationModalProps> = ({
  initialName = '',
  generatedId,
  onCompleteRegistration,
}) => {
  const [name, setName] = useState<string>(
    initialName && initialName !== 'Hammer' ? initialName : ''
  );
  const [phone, setPhone] = useState<string>('');
  const [age, setAge] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    soundManager.playClick();

    const cleanName = name.trim();
    const cleanPhone = phone.replace(/\D/g, '').trim();
    const parsedAge = Number(age.trim());

    if (!cleanName || cleanName.length < 2) {
      soundManager.playInvalid();
      setErrorMsg('कृपया अपना सही नाम (कम से कम 2 अक्षर) डालें!');
      return;
    }
    if (!cleanPhone || cleanPhone.length < 10) {
      soundManager.playInvalid();
      setErrorMsg('कृपया 10 अंकों का सही मोबाइल नंबर डालें!');
      return;
    }
    if (!parsedAge || isNaN(parsedAge) || parsedAge < 5 || parsedAge > 100) {
      soundManager.playInvalid();
      setErrorMsg('कृपया अपनी सही उम्र (Age: 5 - 100) डालें!');
      return;
    }

    setErrorMsg(null);
    setSubmitting(true);
    try {
      await onCompleteRegistration({
        name: cleanName.slice(0, 18),
        phone: cleanPhone.slice(0, 15),
        age: parsedAge,
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm px-5">
      <div className="w-full max-w-[340px] rounded-2xl border-[3px] border-[#ffd24c] bg-gradient-to-b from-[#0d3580] via-[#082259] to-[#041438] shadow-[0_14px_45px_rgba(0,0,0,0.95)] overflow-hidden">
        {/* Royal Gold Header */}
        <div className="bg-gradient-to-r from-[#b87300] via-[#ffd754] to-[#b87300] py-3 px-4 text-center border-b-2 border-[#754600] shadow-md">
          <h2
            className="text-[#231100] font-black text-[18px] tracking-wide uppercase"
            style={{ textShadow: '0 1px 0 rgba(255,255,255,0.6)' }}
          >
            PLAYER REGISTRATION
          </h2>
          <p className="text-[#3b1d00] font-extrabold text-[10.5px] mt-0.5">
            Create Your Official Ludo Profile ID
          </p>
        </div>

        <form onSubmit={handleSubmit} className="p-4 flex flex-col gap-3.5">
          {/* Auto-Assigned Profile ID Preview */}
          <div className="bg-[#04122e] border border-[#2859b8] rounded-xl px-3 py-2 flex items-center justify-between">
            <span className="text-[#8ab4ff] font-bold text-[10.5px] uppercase tracking-wider">
              YOUR PROFILE ID:
            </span>
            <span className="text-[#ffe047] font-black text-[11px] font-mono tracking-tight">
              {generatedId.slice(0, 16)}...
            </span>
          </div>

          {/* 1. Name Input */}
          <div className="flex flex-col gap-1">
            <label className="text-[#ffd966] font-extrabold text-[11.5px] uppercase tracking-wide">
              1. Player Name (आपका नाम) *
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Enter your name (e.g. Rahul)"
              maxLength={18}
              className="w-full h-10 px-3.5 rounded-xl bg-[#05163b] border-2 border-[#2b62c9] text-white font-bold text-[14px] placeholder-[#6588c9] focus:outline-none focus:border-[#ffd24c]"
              autoFocus
            />
          </div>

          {/* 2. Mobile Number Input */}
          <div className="flex flex-col gap-1">
            <label className="text-[#ffd966] font-extrabold text-[11.5px] uppercase tracking-wide">
              2. Mobile Number (मोबाइल नंबर) *
            </label>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
              placeholder="10-digit mobile number"
              maxLength={10}
              className="w-full h-10 px-3.5 rounded-xl bg-[#05163b] border-2 border-[#2b62c9] text-white font-bold text-[14px] placeholder-[#6588c9] focus:outline-none focus:border-[#ffd24c]"
            />
          </div>

          {/* 3. Age Input */}
          <div className="flex flex-col gap-1">
            <label className="text-[#ffd966] font-extrabold text-[11.5px] uppercase tracking-wide">
              3. Your Age (आपकी उम्र) *
            </label>
            <input
              type="number"
              min={5}
              max={100}
              value={age}
              onChange={(e) => setAge(e.target.value.slice(0, 3))}
              placeholder="Enter your age (e.g. 21)"
              className="w-full h-10 px-3.5 rounded-xl bg-[#05163b] border-2 border-[#2b62c9] text-white font-bold text-[14px] placeholder-[#6588c9] focus:outline-none focus:border-[#ffd24c]"
            />
          </div>

          {errorMsg && (
            <div className="bg-[#5c0812] border border-[#ff4d5e] text-[#ffd6d9] text-[11.5px] font-bold px-3 py-2 rounded-lg text-center">
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="mt-1 w-full h-11 rounded-xl bg-gradient-to-b from-[#39e622] via-[#20b80d] to-[#127a04] border-2 border-[#a8ff96] text-white font-black text-[15px] tracking-wider uppercase shadow-[0_5px_15px_rgba(32,184,13,0.45)] active:scale-95 transition-transform cursor-pointer disabled:opacity-60"
            style={{ textShadow: '0 1.5px 0 #0a4502' }}
          >
            {submitting ? 'SAVING TO SERVER...' : 'REGISTER & PLAY'}
          </button>
        </form>
      </div>
    </div>
  );
};
