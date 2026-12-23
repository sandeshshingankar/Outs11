'use client';

import React, { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, ShieldCheck, UserCheck, X } from 'lucide-react';
import { useFirebase } from '@/components/FirebaseProvider';
import { MediaUploader } from '@/components/MediaUploader';
import { markAttachmentsAttached, UploadedAttachment } from '@/lib/media-client';
import { usePopup } from '@/components/PopupProvider';

interface ProfileVerificationModalProps {
  open: boolean;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export function ProfileVerificationModal({
  open,
  onClose,
  onToast,
}: ProfileVerificationModalProps) {
  const { user, profile, updateProfileDetails, submitStudentVerification } = useFirebase();
  const { alert } = usePopup();

  const [fullName, setFullName] = useState('');
  const [bio, setBio] = useState('');
  const [skillsStr, setSkillsStr] = useState('');
  const [verified18Plus, setVerified18Plus] = useState(true);

  const [collegeName, setCollegeName] = useState('');
  const [collegeEmail, setCollegeEmail] = useState('');
  const [idAttachments, setIdAttachments] = useState<UploadedAttachment[]>([]);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingVerify, setSavingVerify] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!open || !profile) return;
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      setFullName(profile.fullName || '');
      setBio(profile.bio || '');
      setSkillsStr((profile.skills || []).join(', '));
      setVerified18Plus(Boolean(profile.verified18Plus));
      setCollegeName(profile.collegeName || '');
      setCollegeEmail(profile.collegeEmail || '');
      setIdAttachments([]);
      setErrorMsg('');
    });
    return () => {
      active = false;
    };
  }, [open, profile]);

  if (!open || !user || !profile) return null;

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setErrorMsg('');
    try {
      await updateProfileDetails({
        fullName,
        bio,
        skills: skillsStr
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        verified18Plus,
      });
      onToast('Student profile saved ✓');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed saving profile.';
      setErrorMsg(msg);
      void alert({ title: 'Profile Save Failed', message: msg, tone: 'error' });
    } finally {
      setSavingProfile(false);
    }
  };

  const failVerify = (msg: string) => {
    setErrorMsg(msg);
    void alert({ title: 'Verification Details', message: msg, tone: 'error' });
  };

  const handleSubmitVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!verified18Plus) {
      failVerify('You must confirm you are 18+ to verify your student status.');
      return;
    }
    if (collegeName.trim().length < 2 || !collegeEmail.includes('@')) {
      failVerify('Please enter your college name and official college email.');
      return;
    }
    if (idAttachments.length === 0) {
      failVerify('Please upload a clear photo or PDF of your College Student ID card.');
      return;
    }

    setSavingVerify(true);
    try {
      const file = idAttachments[0];
      const token = await user.getIdToken();
      await markAttachmentsAttached([file], token, `verify_${user.uid}`);
      await submitStudentVerification({
        collegeName,
        collegeEmail,
        collegeIdFileId: file.fileId,
        verified18Plus,
      });
      onToast('Student ID submitted for admin review ✓');
      onClose();
    } catch (err) {
      failVerify(err instanceof Error ? err.message : 'Failed submitting verification.');
    } finally {
      setSavingVerify(false);
    }
  };

  const statusColor =
    profile.studentVerificationStatus === 'verified'
      ? 'bg-[#DCFCE7] text-[#166534] border-2 border-[#16A34A]'
      : profile.studentVerificationStatus === 'pending'
        ? 'bg-[#FEF3C7] text-[#92400E] border-2 border-[#D97706]'
        : profile.studentVerificationStatus === 'rejected'
          ? 'bg-[#FEE2E2] text-[#991B1B] border-2 border-[#DC2626]'
          : 'bg-[#EDE2FF] text-[#191522] border-2 border-[#191522]';

  return (
    <div
      className="fixed inset-0 z-50 bg-[#191522]/55 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="rounded-3xl bg-[#FFF9EE] text-[#191522] border-2 border-[#191522] shadow-[6px_6px_0_#191522] p-6 max-w-2xl w-full my-auto max-h-[92vh] overflow-y-auto flex flex-col gap-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#EDE2FF] border border-[#191522] text-[11px] font-extrabold text-[#191522] uppercase tracking-wider mb-1">
              Account &amp; Verification
            </span>
            <h3 className="font-headline text-[22px] font-extrabold flex items-center gap-2 text-[#191522]">
              <UserCheck className="w-5 h-5 text-[#6025E8]" aria-hidden="true" />
              <span>Student Profile &amp; College ID Verification</span>
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close profile dialog"
            className="min-w-[40px] min-h-[40px] rounded-full bg-white border-2 border-[#191522] hover:bg-[#EDE2FF] text-[#191522] grid place-items-center cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="p-3.5 rounded-2xl bg-white border-2 border-[#191522] flex flex-wrap items-center justify-between gap-2 text-xs text-[#191522]/80">
          <span>
            <strong className="text-[#191522]">Important:</strong> Signing in with Google authenticates your email only—it
            does <strong className="text-[#191522]">not</strong> auto-verify your college student status.
          </span>
          <span className={`px-2.5 py-1 rounded-full font-extrabold uppercase shrink-0 ${statusColor}`}>
            {profile.studentVerificationStatus}
          </span>
        </div>

        {errorMsg && (
          <p className="p-3 rounded-xl bg-[#FEE2E2] border-2 border-[#DC2626] text-[#991B1B] text-xs font-bold">
            {errorMsg}
          </p>
        )}

        <form onSubmit={handleSaveProfile} className="flex flex-col gap-3">
          <h4 className="text-sm font-extrabold text-[#191522]">1. Public Student Profile</h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1 text-xs font-bold text-[#191522]">
              <span>Full Name</span>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                maxLength={120}
                className="rounded-xl border-2 border-[#191522]/30 bg-white text-[#191522] px-3 py-2 text-sm focus:outline-none focus:border-[#6025E8]"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-bold text-[#191522]">
              <span>Skills (comma separated)</span>
              <input
                type="text"
                value={skillsStr}
                onChange={(e) => setSkillsStr(e.target.value)}
                placeholder="React, Figma, Python, Photography"
                className="rounded-xl border-2 border-[#191522]/30 bg-white text-[#191522] placeholder:text-[#191522]/45 px-3 py-2 text-sm focus:outline-none focus:border-[#6025E8]"
              />
            </label>
          </div>
          <label className="flex flex-col gap-1 text-xs font-bold text-[#191522]">
            <span>Bio</span>
            <textarea
              rows={2}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              maxLength={400}
              placeholder="Year, major, tools you use, and what you help peers with..."
              className="rounded-xl border-2 border-[#191522]/30 bg-white text-[#191522] placeholder:text-[#191522]/45 px-3 py-2 text-sm focus:outline-none focus:border-[#6025E8]"
            />
          </label>
          <label className="flex items-center gap-2 text-xs font-bold text-[#191522]/85 cursor-pointer">
            <input
              type="checkbox"
              checked={verified18Plus}
              onChange={(e) => setVerified18Plus(e.target.checked)}
              className="rounded border-[#191522]/40 accent-[#6025E8]"
            />
            <span>I confirm I am 18+ years old and agree to OUTS11 rules.</span>
          </label>
          <button
            type="submit"
            disabled={savingProfile}
            className="min-h-[42px] px-5 py-2 rounded-full bg-white border-2 border-[#191522] text-[#191522] hover:bg-[#EDE2FF] transition-colors text-xs font-extrabold w-fit cursor-pointer inline-flex items-center gap-1.5 shadow-[2px_2px_0_#191522]"
          >
            {savingProfile && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
            <span>Save Profile Details</span>
          </button>
        </form>

        <form
          onSubmit={handleSubmitVerification}
          className="pt-4 border-t-2 border-[#191522]/15 flex flex-col gap-3"
        >
          <h4 className="text-sm font-extrabold text-[#191522] flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-[#6025E8]" aria-hidden="true" />
            <span>2. College Student ID Verification (Private &amp; Admin-Reviewed)</span>
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1 text-xs font-bold text-[#191522]">
              <span>College / University Name</span>
              <input
                type="text"
                value={collegeName}
                onChange={(e) => setCollegeName(e.target.value)}
                maxLength={120}
                placeholder="e.g., IIT Bombay / DU / VIT"
                className="rounded-xl border-2 border-[#191522]/30 bg-white text-[#191522] placeholder:text-[#191522]/45 px-3 py-2 text-sm focus:outline-none focus:border-[#6025E8]"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-bold text-[#191522]">
              <span>Official College Email</span>
              <input
                type="email"
                value={collegeEmail}
                onChange={(e) => setCollegeEmail(e.target.value)}
                maxLength={150}
                placeholder="name@college.edu.in"
                className="rounded-xl border-2 border-[#191522]/30 bg-white text-[#191522] placeholder:text-[#191522]/45 px-3 py-2 text-sm focus:outline-none focus:border-[#6025E8]"
              />
            </label>
          </div>

          <MediaUploader
            module="verification"
            attachments={idAttachments}
            onChange={setIdAttachments}
            allowedKinds={['image', 'document']}
            visibility="private"
            maxFiles={1}
            maxImages={1}
            compact
            label="Upload College ID Card (Stored Privately — Only Visible to You & Admins)"
          />

          <button
            type="submit"
            disabled={savingVerify || profile.studentVerificationStatus === 'verified'}
            className="min-h-[44px] px-5 py-2.5 rounded-full bg-[#6025E8] text-white border-2 border-[#191522] shadow-[3px_3px_0_#191522] text-xs font-extrabold w-fit cursor-pointer inline-flex items-center gap-1.5 hover:bg-[#4F1CC4] disabled:opacity-50"
          >
            {savingVerify ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>
              {profile.studentVerificationStatus === 'verified'
                ? 'College Student Status Verified ✓'
                : 'Submit for Student Verification'}
            </span>
          </button>
        </form>
      </div>
    </div>
  );
}
