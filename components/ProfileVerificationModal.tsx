'use client';

import React, { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, ShieldCheck, UserCheck, X } from 'lucide-react';
import { useFirebase } from '@/components/FirebaseProvider';
import { MediaUploader } from '@/components/MediaUploader';
import { markAttachmentsAttached, UploadedAttachment } from '@/lib/media-client';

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
      setErrorMsg(err instanceof Error ? err.message : 'Failed saving profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSubmitVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!verified18Plus) {
      setErrorMsg('You must confirm you are 18+ to verify your student status.');
      return;
    }
    if (collegeName.trim().length < 2 || !collegeEmail.includes('@')) {
      setErrorMsg('Please enter your college name and official college email.');
      return;
    }
    if (idAttachments.length === 0) {
      setErrorMsg('Please upload a clear photo or PDF of your College Student ID card.');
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
      setErrorMsg(err instanceof Error ? err.message : 'Failed submitting verification.');
    } finally {
      setSavingVerify(false);
    }
  };

  const statusColor =
    profile.studentVerificationStatus === 'verified'
      ? 'bg-success-soft text-on-success-soft'
      : profile.studentVerificationStatus === 'pending'
        ? 'bg-warning-soft text-on-warning-soft'
        : profile.studentVerificationStatus === 'rejected'
          ? 'bg-error-soft text-on-error-soft'
          : 'bg-light-surface border border-light-outline';

  return (
    <div
      className="fixed inset-0 z-50 bg-brand-midnight/65 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="rounded-3xl bg-light-surface-container text-light-on-surface border border-light-outline shadow-xl p-6 max-w-2xl w-full my-auto max-h-[92vh] overflow-y-auto flex flex-col gap-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="text-xs font-bold text-brand-purple uppercase">
              Account &amp; Verification
            </span>
            <h3 className="font-headline text-[22px] font-bold flex items-center gap-2">
              <UserCheck className="w-5 h-5 text-brand-purple" aria-hidden="true" />
              <span>Student Profile &amp; College ID Verification</span>
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close profile dialog"
            className="p-1.5 rounded-full hover:bg-light-surface cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="p-3.5 rounded-2xl bg-brand-lavender/50 border border-light-outline flex items-center justify-between gap-2 text-xs">
          <span>
            <strong>Important:</strong> Signing in with Google authenticates your email only—it
            does <strong>not</strong> auto-verify your college student status.
          </span>
          <span className={`px-2.5 py-1 rounded-full font-bold uppercase shrink-0 ${statusColor}`}>
            {profile.studentVerificationStatus}
          </span>
        </div>

        {errorMsg && (
          <p className="p-3 rounded-xl bg-error-soft text-on-error-soft text-xs font-bold">
            {errorMsg}
          </p>
        )}

        <form onSubmit={handleSaveProfile} className="flex flex-col gap-3">
          <h4 className="text-sm font-bold">1. Public Student Profile</h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1 text-xs font-bold">
              <span>Full Name</span>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                maxLength={120}
                className="rounded-lg border border-light-outline bg-light-surface px-3 py-2 text-sm"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-bold">
              <span>Skills (comma separated)</span>
              <input
                type="text"
                value={skillsStr}
                onChange={(e) => setSkillsStr(e.target.value)}
                placeholder="React, Figma, Python, Photography"
                className="rounded-lg border border-light-outline bg-light-surface px-3 py-2 text-sm"
              />
            </label>
          </div>
          <label className="flex flex-col gap-1 text-xs font-bold">
            <span>Bio</span>
            <textarea
              rows={2}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              maxLength={400}
              placeholder="Year, major, tools you use, and what you help peers with..."
              className="rounded-lg border border-light-outline bg-light-surface px-3 py-2 text-sm"
            />
          </label>
          <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
            <input
              type="checkbox"
              checked={verified18Plus}
              onChange={(e) => setVerified18Plus(e.target.checked)}
              className="rounded border-light-outline text-brand-purple"
            />
            <span>I confirm I am 18+ years old and agree to OUTS11 rules.</span>
          </label>
          <button
            type="submit"
            disabled={savingProfile}
            className="px-5 py-2 rounded-full bg-brand-midnight text-on-brand-midnight text-xs font-bold w-fit cursor-pointer inline-flex items-center gap-1.5"
          >
            {savingProfile && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
            <span>Save Profile Details</span>
          </button>
        </form>

        <form
          onSubmit={handleSubmitVerification}
          className="pt-4 border-t border-light-outline-variant flex flex-col gap-3"
        >
          <h4 className="text-sm font-bold flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-brand-purple" aria-hidden="true" />
            <span>2. College Student ID Verification (Private &amp; Admin-Reviewed)</span>
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1 text-xs font-bold">
              <span>College / University Name</span>
              <input
                type="text"
                value={collegeName}
                onChange={(e) => setCollegeName(e.target.value)}
                maxLength={120}
                placeholder="e.g., IIT Bombay / DU / VIT"
                className="rounded-lg border border-light-outline bg-light-surface px-3 py-2 text-sm"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-bold">
              <span>Official College Email</span>
              <input
                type="email"
                value={collegeEmail}
                onChange={(e) => setCollegeEmail(e.target.value)}
                maxLength={150}
                placeholder="name@college.edu.in"
                className="rounded-lg border border-light-outline bg-light-surface px-3 py-2 text-sm"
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
            className="px-5 py-2.5 rounded-full bg-brand-purple text-on-brand-purple text-xs font-bold w-fit cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-50"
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
