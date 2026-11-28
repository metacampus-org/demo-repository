'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { TurnstileWidget } from '@/components/turnstile-widget';
import { toast } from '@/hooks/use-toast';
import { isValidEduEmail, EDU_EMAIL_ERROR } from '@/lib/edu-email';
import { GraduationCap, Upload, AlertCircle, CheckCircle, ArrowLeft } from 'lucide-react';

interface FormData {
  institutionName: string;
  institutionWebsite: string;
  contactName: string;
  contactTitle: string;
  contactEmail: string;
  contactPhone: string;
  verificationDocuments: string;
}

interface FormErrors {
  institutionName?: string;
  institutionWebsite?: string;
  contactName?: string;
  contactTitle?: string;
  contactEmail?: string;
  turnstile?: string;
}

const INITIAL_FORM_DATA: FormData = {
  institutionName: '',
  institutionWebsite: '',
  contactName: '',
  contactTitle: '',
  contactEmail: '',
  contactPhone: '',
  verificationDocuments: '',
};

export default function UniversitySignupPage() {
  const router = useRouter();

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [formData, setFormData] = useState<FormData>(INITIAL_FORM_DATA);
  const [errors, setErrors] = useState<FormErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string>('');
  const [turnstileResetNonce, setTurnstileResetNonce] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [requestId, setRequestId] = useState<string>('');
  // "received" = read-only demo: emailed to the team, not stored for review
  const [submitStatus, setSubmitStatus] = useState<string>('pending');

  const validateEmailField = (value: string): string | undefined => {
    const trimmed = value.trim();
    if (!trimmed) {
      return 'Official .edu contact email is required';
    }
    if (!isValidEduEmail(trimmed)) {
      return EDU_EMAIL_ERROR;
    }
    return undefined;
  };

  const validateForm = (): boolean => {
    const newErrors: FormErrors = {};

    if (!formData.institutionName.trim()) {
      newErrors.institutionName = 'Institution name is required';
    }

    if (!formData.institutionWebsite.trim()) {
      newErrors.institutionWebsite = 'Institution website is required';
    } else {
      try {
        const parsed = new URL(formData.institutionWebsite.trim());
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          newErrors.institutionWebsite =
            'Please enter a valid website URL (including http:// or https://)';
        }
      } catch {
        newErrors.institutionWebsite =
          'Please enter a valid website URL (including http:// or https://)';
      }
    }

    if (!formData.contactName.trim()) {
      newErrors.contactName = 'Contact name is required';
    }

    if (!formData.contactTitle.trim()) {
      newErrors.contactTitle = 'Title / role is required';
    }

    const emailError = validateEmailField(formData.contactEmail);
    if (emailError) {
      newErrors.contactEmail = emailError;
    }

    if (!turnstileToken) {
      newErrors.turnstile = 'Please complete the verification challenge before submitting.';
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleInputChange = (field: keyof FormData, value: string) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
    setSubmitError(null);
    if (field in errors) {
      setErrors((prev) => ({ ...prev, [field]: undefined }));
    }
  };

  const handleEmailBlur = () => {
    if (formData.contactEmail.trim()) {
      const emailError = validateEmailField(formData.contactEmail);
      setErrors((prev) => ({ ...prev, contactEmail: emailError }));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    if (!validateForm()) {
      toast({
        title: 'Validation Error',
        description: 'Please fix the highlighted fields before submitting.',
        variant: 'destructive',
      });
      return;
    }

    setIsSubmitting(true);

    try {
      const response = await fetch('/api/university-signup', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          institutionName: formData.institutionName.trim(),
          institutionWebsite: formData.institutionWebsite.trim(),
          contactName: formData.contactName.trim(),
          contactTitle: formData.contactTitle.trim(),
          contactEmail: formData.contactEmail.trim(),
          contactPhone: formData.contactPhone.trim() || undefined,
          verificationDocuments: formData.verificationDocuments.trim()
            ? formData.verificationDocuments
                .split('\n')
                .map((doc) => doc.trim())
                .filter(Boolean)
            : [],
          turnstileToken,
        }),
      });

      const result = await response.json();

      if (response.ok && result.success) {
        const received = result.status === 'received';
        setRequestId(result.requestId ?? '');
        setSubmitStatus(received ? 'received' : 'pending');
        setIsSubmitted(true);

        toast({
          title: 'Application Submitted',
          description: received
            ? 'Thank you. Our team will be in touch.'
            : 'Your university registration request is pending review.',
        });
      } else {
        const message = result.error || result.message || 'Failed to submit application';
        setSubmitError(message);
        // Reset Turnstile token since tokens are single-use
        setTurnstileToken('');
        setTurnstileResetNonce((n) => n + 1);
        throw new Error(message);
      }
    } catch (error) {
      console.error('Error submitting form:', error);
      toast({
        title: 'Submission Failed',
        description:
          error instanceof Error
            ? error.message
            : 'Failed to submit application. Please try again.',
        variant: 'destructive',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isSubmitted) {
    return (
      <div className="min-h-screen bg-background py-12 px-4">
        <div className="container mx-auto max-w-2xl">
          <Card className="border-emerald-200 bg-emerald-50/70">
            <CardHeader className="text-center">
              <CheckCircle className="h-14 w-14 text-emerald-600 mx-auto mb-3" />
              <CardTitle className="text-2xl text-emerald-900">
                Registration Request Submitted
              </CardTitle>
              <CardDescription className="text-emerald-800">
                {submitStatus === 'received'
                  ? 'Thank you. Your details were sent to the metaCAMPUS team.'
                  : 'Your university registration request has been received and is pending review.'}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="bg-card p-4 rounded-lg border border-border space-y-2">
                {requestId && (
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">Request ID</span>
                    <span className="font-mono font-medium">{requestId}</span>
                  </div>
                )}
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">Institution</span>
                  <span className="font-medium">{formData.institutionName}</span>
                </div>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">Contact Email</span>
                  <span className="font-medium">{formData.contactEmail}</span>
                </div>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">Status</span>
                  <span className="font-medium text-primary">
                    {submitStatus === 'received' ? 'Received' : 'Pending Review'}
                  </span>
                </div>
              </div>

              <div className="space-y-2">
                <h4 className="font-semibold text-emerald-900">What happens next?</h4>
                <ul className="text-sm text-emerald-800 space-y-1">
                  {submitStatus === 'received' ? (
                    <>
                      <li>• The metaCAMPUS team has your contact details</li>
                      <li>• We will reach out to {formData.contactEmail}</li>
                    </>
                  ) : (
                    <>
                      <li>• Our administrators will review your institution&apos;s request</li>
                      <li>• Updates will be sent to {formData.contactEmail}</li>
                      <li>
                        • Once approved, you can sign in to manage student records on metaCAMPUS
                      </li>
                    </>
                  )}
                </ul>
              </div>

              <div className="flex gap-4 pt-4">
                <Button onClick={() => router.push('/')} className="flex-1">
                  Return to Home
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    setIsSubmitted(false);
                    setIsFormOpen(false);
                    setFormData(INITIAL_FORM_DATA);
                    setErrors({});
                    setSubmitError(null);
                    setTurnstileToken('');
                    setTurnstileResetNonce((n) => n + 1);
                    setRequestId('');
                  }}
                  className="flex-1"
                >
                  Submit Another Request
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background py-10 px-4">
      <div className="container mx-auto max-w-2xl">
        <Card>
          <CardHeader className="text-center pb-4">
            <GraduationCap className="h-14 w-14 text-primary mx-auto mb-3" />
            <h1 className="font-display text-2xl sm:text-3xl font-medium tracking-tight text-foreground">
              Request administrative access to manage student records on metaCAMPUS
            </h1>
          </CardHeader>

          <CardContent>
            {!isFormOpen ? (
              <div className="text-center space-y-6">
                <div className="bg-muted/80 border border-border rounded-xl p-5">
                  <AlertCircle className="h-8 w-8 text-primary mx-auto mb-2" />
                  <p className="text-foreground font-semibold">Registration Required</p>
                  <p className="text-muted-foreground text-sm mt-1">
                    Submit your institution&apos;s official details and a .edu contact email for
                    review. An administrator will verify your request before granting portal access.
                  </p>
                </div>

                <Button
                  type="button"
                  onClick={() => setIsFormOpen(true)}
                  size="lg"
                  className="w-full"
                >
                  Connect with metaCAMPUS
                </Button>

                <div className="text-left space-y-3 pt-5 border-t border-border">
                  <h2 className="font-sans text-sm font-semibold text-foreground">
                    Requirements for University Registration:
                  </h2>
                  <ul className="text-sm text-muted-foreground space-y-1.5">
                    <li>• Official .edu email address for the institutional contact</li>
                    <li>• Contact name, title/role, and institution details</li>
                    <li>• Official institutional website for verification</li>
                    <li>• Verification check and approval from the metaCAMPUS team</li>
                  </ul>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-5" noValidate>
                <div className="flex items-center justify-between border-b border-border pb-3">
                  <div>
                    <h2 className="font-sans text-base font-semibold text-foreground">
                      University Registration Form
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      All requests are reviewed by a metaCAMPUS administrator.
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setIsFormOpen(false);
                      setSubmitError(null);
                    }}
                  >
                    <ArrowLeft className="h-4 w-4 mr-1" />
                    Back
                  </Button>
                </div>

                {submitError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
                  >
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{submitError}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="institutionName">
                      Institution Name <span className="text-destructive">*</span>
                    </Label>
                    <Input
                      id="institutionName"
                      type="text"
                      placeholder="e.g., University of Technology"
                      value={formData.institutionName}
                      onChange={(e) => handleInputChange('institutionName', e.target.value)}
                      className={errors.institutionName ? 'border-destructive' : ''}
                    />
                    {errors.institutionName && (
                      <p className="text-destructive text-xs">{errors.institutionName}</p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="institutionWebsite">
                      Institution Website <span className="text-destructive">*</span>
                    </Label>
                    <Input
                      id="institutionWebsite"
                      type="url"
                      placeholder="https://www.university.edu"
                      value={formData.institutionWebsite}
                      onChange={(e) => handleInputChange('institutionWebsite', e.target.value)}
                      className={errors.institutionWebsite ? 'border-destructive' : ''}
                    />
                    {errors.institutionWebsite && (
                      <p className="text-destructive text-xs">{errors.institutionWebsite}</p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="contactName">
                      Contact Name <span className="text-destructive">*</span>
                    </Label>
                    <Input
                      id="contactName"
                      type="text"
                      placeholder="e.g., Dr. Jane Smith"
                      value={formData.contactName}
                      onChange={(e) => handleInputChange('contactName', e.target.value)}
                      className={errors.contactName ? 'border-destructive' : ''}
                    />
                    {errors.contactName && (
                      <p className="text-destructive text-xs">{errors.contactName}</p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="contactTitle">
                      Title / Role <span className="text-destructive">*</span>
                    </Label>
                    <Input
                      id="contactTitle"
                      type="text"
                      placeholder="e.g., University Registrar"
                      value={formData.contactTitle}
                      onChange={(e) => handleInputChange('contactTitle', e.target.value)}
                      className={errors.contactTitle ? 'border-destructive' : ''}
                    />
                    {errors.contactTitle && (
                      <p className="text-destructive text-xs">{errors.contactTitle}</p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="contactEmail">
                      Official .edu Email <span className="text-destructive">*</span>
                    </Label>
                    <Input
                      id="contactEmail"
                      type="email"
                      placeholder="registrar@university.edu"
                      value={formData.contactEmail}
                      onChange={(e) => handleInputChange('contactEmail', e.target.value)}
                      onBlur={handleEmailBlur}
                      aria-invalid={Boolean(errors.contactEmail)}
                      className={errors.contactEmail ? 'border-destructive' : ''}
                    />
                    {errors.contactEmail && (
                      <p role="alert" className="text-destructive text-xs">
                        {errors.contactEmail}
                      </p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="contactPhone">Phone Number (Optional)</Label>
                    <Input
                      id="contactPhone"
                      type="tel"
                      placeholder="e.g., +1 (555) 123-4567"
                      value={formData.contactPhone}
                      onChange={(e) => handleInputChange('contactPhone', e.target.value)}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="verificationDocuments">
                    Verification Documents / Notes (Optional)
                  </Label>
                  <Textarea
                    id="verificationDocuments"
                    placeholder="List any accreditation links, office details, or verification documents (one per line)"
                    value={formData.verificationDocuments}
                    onChange={(e) => handleInputChange('verificationDocuments', e.target.value)}
                    rows={3}
                  />
                  <p className="text-xs text-muted-foreground">
                    <Upload className="h-3 w-3 inline mr-1" />
                    Provide links or document names to help our administrators verify your
                    institution
                  </p>
                </div>

                <div className="space-y-2">
                  <Label>
                    Security Verification <span className="text-destructive">*</span>
                  </Label>
                  <TurnstileWidget
                    onVerify={(token) => {
                      setTurnstileToken(token);
                      setErrors((prev) => ({ ...prev, turnstile: undefined }));
                    }}
                    onExpire={() => setTurnstileToken('')}
                    onError={() => {
                      setTurnstileToken('');
                      setErrors((prev) => ({
                        ...prev,
                        turnstile: 'Verification challenge encountered an error. Please retry.',
                      }));
                    }}
                    resetNonce={turnstileResetNonce}
                  />
                  {errors.turnstile && (
                    <p className="text-destructive text-xs">{errors.turnstile}</p>
                  )}
                </div>

                <Button
                  type="submit"
                  className="w-full"
                  size="lg"
                  disabled={isSubmitting || !turnstileToken}
                >
                  {isSubmitting ? 'Submitting Request...' : 'Submit Registration Request'}
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
