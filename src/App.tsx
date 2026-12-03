import React, { useCallback, useEffect, useState } from 'react';
import { 
  Terminal, 
  BookOpen, 
  GraduationCap, 
  Settings, 
  TrendingUp, 
  Award, 
  Compass, 
  Flame, 
  ShieldAlert,
  Menu,
  X,
  Code2,
  Clock,
  LogOut,
  Sparkles,
  Inbox,
  UserRound,
  LayoutDashboard,
  Users,
  Library,
  ClipboardCheck,
  BarChart3,
  FileBarChart,
  FileText,
  SlidersHorizontal,
  ChevronLeft,
  ChevronRight,
  Film,
  PanelTop,
  CheckCircle2
} from 'lucide-react';

// Import Types
import { 
  Persona, 
  AuthenticatedUser,
  StudentSubView, 
  TeacherSubView, 
  VideoLesson, 
  AssessmentQuestion, 
  LeaderboardUser, 
  PendingSubmission, 
  MonitoringRequest,
  NotificationItem,
  PracticeSubmission,
  AdaptiveRecommendation
} from './types';
import type { StudentResultsData } from './services/interpretation';

// Import Mock Data
import { 
  INITIAL_JAVA_FILES, 
  INITIAL_QUESTIONS, 
  INITIAL_SUBMISSIONS, 
} from './data/mockData';
import { OOP_COURSE_LESSONS, applyOopLessonCitation } from './data/oopCourse';
import { PRACTICE_CHALLENGES } from './oopPracticeCatalog';
import { lessonVideos } from './data/lessonVideos';
import {
  ensureStudentProgress,
  findStudentProgress,
  progressToLeaderboardUser,
  recordPracticeSubmission,
  recordQuizAttempt,
  recordVideoProgress,
  STUDENT_PROGRESS_KEY
} from './data/studentProgress';

// Import Sub Components
import LandingPage from './components/LandingPage';
import StudentDashboard from './components/StudentDashboard';
import PracticeIDE from './components/PracticeIDE';
import VideoTutorials from './components/VideoTutorials';
import Assessments from './components/Assessments';
import JavaSwingModule from './components/JavaSwingModule';
import Leaderboard from './components/Leaderboard';
import TeacherPortal from './components/TeacherPortal';
import AuthPage from './components/AuthPage';
import ProfilePage from './components/ProfilePage';
import PreTestAssessment from './components/PreTestAssessment';
import LessonsPage from './components/LessonsPage';
import { API_BASE_URL, appApi, authApi, getAuthToken, monitoringApi, notificationApi, practiceApi, progressApi, recommendationApi, setAuthToken, userApi } from './services/api';
import { generateRuleBasedRecommendation, getRecommendationHistory, storeRecommendation } from './services/recommendationEngine';
import { getCanonicalStudentId, recommendationBelongsToStudent } from './services/identity';
const NEW_STUDENT_PROGRESS = {
  streak: 0,
  points: 0,
  completedLessonsCount: 0
};

const OOP_LESSON_COUNT = OOP_COURSE_LESSONS.length;
const clampCompletedLessons = (count: number) => Math.min(Math.max(count, 0), OOP_LESSON_COUNT);
const normalizeRosterName = (value: string) =>
  value
    .toLowerCase()
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const rankLeaderboard = (users: LeaderboardUser[]) =>
  [...users]
    .sort((a, b) => b.points - a.points || a.name.localeCompare(b.name))
    .map((user, index) => ({ ...user, rank: index + 1 }));

const getTeacherScopedLeaderboard = (
  users: LeaderboardUser[],
  currentUser: AuthenticatedUser | null,
  monitoringRequests: MonitoringRequest[]
) => {
  if (!currentUser) return users;

  const acceptedRequests = monitoringRequests.filter(req => req.status === 'accepted');

  const teacherRosterNames = (teacherEmail: string) =>
    acceptedRequests
      .filter(req => req.teacherEmail.toLowerCase() === teacherEmail.toLowerCase())
      .map(req => normalizeRosterName(req.studentName));

  const normalizeUser = (user: LeaderboardUser) => normalizeRosterName(user.name);

  if (currentUser.role === 'teacher') {
    const teacherAcceptedNames = teacherRosterNames(currentUser.email);
    if (!teacherAcceptedNames.length) return users;

    return users.filter(user => {
      const candidate = normalizeUser(user);
      return teacherAcceptedNames.some(accepted => {
        if (!accepted || !candidate) return false;
        return accepted === candidate || candidate.includes(accepted) || accepted.includes(candidate);
      });
    });
  }

  if (currentUser.role === 'student') {
    const acceptedTeachers = acceptedRequests
      .filter(req => req.studentEmail.toLowerCase() === currentUser.email.toLowerCase())
      .map(req => req.teacherEmail.toLowerCase());

    if (!acceptedTeachers.length) return users;

    const invitedNames = acceptedRequests
      .filter(req => acceptedTeachers.includes(req.teacherEmail.toLowerCase()))
      .map(req => normalizeRosterName(req.studentName));

    if (!invitedNames.length) return users;

    return users.filter(user => {
      const candidate = normalizeUser(user);
      if (user.isCurrentUser) return true;
      return invitedNames.some(accepted => {
        if (!accepted || !candidate) return false;
        return accepted === candidate || candidate.includes(accepted) || accepted.includes(candidate);
      });
    });
  }

  return users;
};

const getProgressSnapshotForRequest = (request: MonitoringRequest) =>
  findStudentProgress(
    getCanonicalStudentId({ id: request.studentId, email: request.studentEmail, name: request.studentName }),
    request.studentEmail,
    request.studentName
  );

const upsertCurrentRegisteredStudent = (
  users: LeaderboardUser[],
  currentUser: AuthenticatedUser | null,
  progress = NEW_STUDENT_PROGRESS
) => {
  if (!currentUser || currentUser.role !== 'student' || currentUser.accountSource !== 'custom') {
    return rankLeaderboard(users);
  }

  const displayName = `${currentUser.name} (You)`;
  const matchesCurrentUser = (entry: LeaderboardUser) =>
    entry.isCurrentUser || entry.name === currentUser.name || entry.name === displayName;
  const hasCurrentUser = users.some(matchesCurrentUser);
  const nextUsers = hasCurrentUser
    ? users.map(entry => matchesCurrentUser(entry)
      ? {
          ...entry,
          name: displayName,
          points: progress.points,
          streak: progress.streak,
          badges: [],
          isCurrentUser: true,
          avatar: entry.avatar || currentUser.avatar,
          trend: entry.trend || 'stable'
        }
      : { ...entry, isCurrentUser: false })
    : [
        ...users.map(entry => ({ ...entry, isCurrentUser: false })),
        {
          rank: users.length + 1,
          name: displayName,
          points: progress.points,
          badges: [],
          streak: progress.streak,
          isCurrentUser: true,
          avatar: currentUser.avatar,
          trend: 'stable' as const
        }
      ];

  return rankLeaderboard(nextUsers);
};

const mergeCurrentProgressIntoLeaderboard = (
  users: LeaderboardUser[],
  currentUser: AuthenticatedUser | null,
  studentProgress: ReturnType<typeof ensureStudentProgress>,
  streak: number
) => {
  const nextUsers = upsertCurrentRegisteredStudent(users, currentUser, {
    points: studentProgress.overallProgress,
    streak,
    completedLessonsCount: studentProgress.completedLessons
  });

  return rankLeaderboard(nextUsers.map(user => user.isCurrentUser ? {
    ...user,
    ...progressToLeaderboardUser(studentProgress, user.rank),
    name: `${currentUser?.name || studentProgress.studentName} (You)`,
    isCurrentUser: true,
    streak
  } : user));
};
const SESSION_USER_KEY = 'oophub_current_user';
const SESSION_VIEW_KEY = 'oophub_workspace_view';
const LEADERBOARD_KEY = 'oophub_leaderboard_users';
// Admin is intentionally not an available application persona.
const PERSONAS: Persona[] = ['public', 'student', 'teacher'];
const STUDENT_TABS: StudentSubView[] = [
  'dashboard',
  'lessons',
  'pretest',
  'diagnostic-results',
  'ide',
  'profile',
  'videos',
  'assessments',
  'swing',
  'leaderboard'
];
const TEACHER_TABS: TeacherSubView[] = ['dashboard', 'students', 'submission-review', 'profile'];

const isPersona = (value: unknown): value is Persona =>
  typeof value === 'string' && PERSONAS.includes(value as Persona);

const mapDatabaseLessonToVideoLesson = (lesson: any): VideoLesson => ({
  id: String(lesson.id),
  title: lesson.title || 'Untitled Lecture',
  duration: lesson.duration || '',
  sequence: Number(lesson.sequence || 0),
  status: lesson.status === 'Published' || lesson.status === 'active' ? 'active' : 'locked',
  videoUrl: lesson.videoUrl || lesson.video_url || '',
  description: lesson.description || '',
  concepts: Array.isArray(lesson.learningObjectives) ? lesson.learningObjectives : [],
  module: lesson.module || '',
  difficulty: lesson.metadata?.difficulty || 'Beginner',
  language: lesson.metadata?.language || 'Java',
  category: lesson.metadata?.category || '',
  courseId: lesson.metadata?.courseId || 'oop',
  thumbnailUrl: lesson.metadata?.thumbnailUrl || '',
  createdAt: lesson.createdAt || lesson.created_at,
  createdBy: lesson.metadata?.createdBy || '',
  video_title: lesson.video_title || lesson.metadata?.video_title,
  creator_name: lesson.creator_name || lesson.metadata?.creator_name,
  publisher_name: lesson.publisher_name || lesson.metadata?.publisher_name,
  source_url: lesson.source_url || lesson.metadata?.source_url,
  publication_date: lesson.publication_date || lesson.metadata?.publication_date,
  accessed_date: lesson.accessed_date || lesson.metadata?.accessed_date,
  license_type: lesson.license_type || lesson.metadata?.license_type,
  citation_created_at: lesson.citation_created_at || lesson.metadata?.citation_created_at,
  citation_text: lesson.citation_text || lesson.metadata?.citation_text,
  citation_url: lesson.citation_url || lesson.metadata?.citation_url
});

const sanitizeUser = (value: unknown): AuthenticatedUser | null => {
  if (!value || typeof value !== 'object') return null;
  const user = value as Partial<AuthenticatedUser>;
  if (!user.name || !user.email || !isPersona(user.role) || user.role === 'public') return null;
  return user as AuthenticatedUser;
};

const sanitizeWorkspaceView = (value: unknown): WorkspaceViewState => {
  if (!value || typeof value !== 'object') return {};
  const view = value as WorkspaceViewState;

  return {
    persona: isPersona(view.persona) ? view.persona : undefined,
    studentTab: STUDENT_TABS.includes(view.studentTab as StudentSubView) ? view.studentTab : undefined,
    teacherTab: TEACHER_TABS.includes(view.teacherTab as TeacherSubView) ? view.teacherTab : undefined,
  };
};

type WorkspaceViewState = {
  persona?: Persona;
  studentTab?: StudentSubView;
  teacherTab?: TeacherSubView;
};

const readSessionUser = (): AuthenticatedUser | null => {
  try {
    const saved = localStorage.getItem(SESSION_USER_KEY);
    const user = saved ? sanitizeUser(JSON.parse(saved)) : null;
    const token = getAuthToken();
    if (user) {
      if (!user.token && token) {
        user.token = token;
      } else if (user.token && !token) {
        setAuthToken(user.token);
      }
    }
    return user;
  } catch {
    return null;
  }
};

const readWorkspaceView = (): WorkspaceViewState => {
  try {
    const saved = localStorage.getItem(SESSION_VIEW_KEY);
    return saved ? sanitizeWorkspaceView(JSON.parse(saved)) : {};
  } catch {
    return {};
  }
};

const persistSessionUser = (user: AuthenticatedUser) => {
  try {
    const token = user.token || getAuthToken();
    const userToSave: AuthenticatedUser = { ...user, token };
    localStorage.setItem(SESSION_USER_KEY, JSON.stringify(userToSave));
    const canonicalId = user.id || user.userId || user.email;
    if (canonicalId) localStorage.setItem('oophub_current_user_id', canonicalId);
    if (token) setAuthToken(token);
  } catch {
    // The active React session still works if storage is unavailable.
  }
};

const STUDENT_STORAGE_KEYS = [
  SESSION_USER_KEY,
  SESSION_VIEW_KEY,
  'oophub_current_user_id',
  'oophub_video_lessons',
  'oophub_student_oop_progress',
  'oophub_practice_drafts',
  'oophub_practice_submissions',
  'oophub_oop_video_progress',
  'oophub_oop_quiz_attempts',
  'oophub_swing_lesson_progress',
  'oophub_swing_quiz_attempts',
  'oophub_swing_practice_drafts',
  'oophub_swing_submissions',
  'oophub_swing_quiz_history',
  'oophub_adaptive_recommendation_history',
  'oophub_monitoring_requests',
  'selected_lesson_id'
];

const clearSessionUser = () => {
  try {
    STUDENT_STORAGE_KEYS.forEach(key => localStorage.removeItem(key));
    const allKeys = Object.keys(localStorage);
    allKeys.forEach(key => {
      if (
        key.startsWith('oophub_swing_quiz_history_') ||
        key.startsWith('oophub_swing_practice_drafts_') ||
        key.startsWith('oophub_practice_drafts_') ||
        key.startsWith('oophub_adaptive_recommendation_history_')
      ) {
        localStorage.removeItem(key);
      }
    });
  } catch {
    // Logout should still complete even if storage cleanup is blocked.
  }
};

const readStoredJson = <T,>(key: string, fallback: T): T => {
  try {
    const saved = localStorage.getItem(key);
    return saved ? JSON.parse(saved) : fallback;
  } catch {
    return fallback;
  }
};

const saveStoredJson = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // The current React state is still the source of truth for this render.
  }
};

const practiceSubmissionToPending = (submission: PracticeSubmission): PendingSubmission => ({
  id: submission.id,
  studentId: submission.studentId,
  studentEmail: submission.studentEmail,
  studentName: submission.studentName,
  section: submission.section,
  challengeName: submission.challengeTitle,
  submittedAt: 'Just Now',
  status: 'pending',
  code: submission.sourceCode,
  grade: submission.teacherScore,
  score: submission.score ?? undefined,
  topicId: submission.topicId,
  topicTitle: submission.topicTitle,
  compileStatus: submission.compileStatus,
  runtime: submission.runtime,
  memoryUsage: submission.memoryUsage,
  programOutput: submission.programOutput,
  errorMessage: submission.errorMessage,
  isLocked: submission.isLocked,
  testResults: submission.testResults,
  feedback: submission.feedback || 'Waiting for teacher review.'
});

const practiceSubmissionRowToPending = (row: any): PendingSubmission => {
  const autoScore = row.score === null || row.score === undefined ? undefined : Number(row.score);
  const teacherScore = row.teacher_score === null || row.teacher_score === undefined ? undefined : Number(row.teacher_score);
  const reviewStatus = String(row.review_status || row.submissionStatus || (teacherScore === undefined ? 'pending' : 'reviewed'));
  const status: PendingSubmission['status'] = ['pending_review', 'submitted', 'graded', 'returned', 'reviewed', 'passed', 'failed', 'reopened'].includes(reviewStatus)
    ? reviewStatus as PendingSubmission['status']
    : 'pending';

  return {
    id: String(row.id),
    studentId: row.student_id || '',
    studentEmail: row.student_email || row.student_id || '',
    studentName: row.student_name || row.student_email || row.student_id || 'Student',
    section: row.section || 'Unassigned',
    challengeName: row.challenge_title || row.challenge_id || 'Practice Challenge',
    submittedAt: row.submitted_at || '',
    status,
    code: row.source_code || '',
    grade: teacherScore,
    score: autoScore,
    teacherScore,
    topicId: row.topic_id,
    topicTitle: row.lesson_id || row.topic_id || 'Practice IDE',
    requirements: Array.isArray(row.challenge_requirements) ? row.challenge_requirements : [],
    sampleOutput: row.challenge_sample_output || '',
    compileStatus: row.compile_status || 'not_run',
    runtime: row.runtime === null || row.runtime === undefined ? undefined : Number(row.runtime),
    memoryUsage: row.memory_usage === null || row.memory_usage === undefined ? undefined : Number(row.memory_usage),
    programOutput: row.program_output || '',
    errorMessage: row.error_message || '',
    isLocked: Boolean(row.is_locked),
    testResults: row.test_results || [],
    feedback: row.teacher_feedback || 'Waiting for teacher review.',
    gradedAt: row.graded_at,
    reviewStatus,
    remedialRequired: row.remedial_required === null || row.remedial_required === undefined ? undefined : Boolean(row.remedial_required)
  };
};

export default function App() {
  const savedUser = readSessionUser();
  const savedView = readWorkspaceView();

  // Core Persona and Navigation state
  const [persona, setPersona] = useState<Persona>(savedUser?.role ?? 'public');
  const [studentTab, setStudentTab] = useState<StudentSubView>(savedView.studentTab ?? 'dashboard');
  const [teacherTab, setTeacherTab] = useState<TeacherSubView>(savedView.teacherTab ?? 'dashboard');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);

  // Global theme state
  const [currentUser, setCurrentUser] = useState<AuthenticatedUser | null>(savedUser);
  const [authMode, setAuthMode] = useState<'login' | 'register' | null>(null);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [isRestoringSession, setIsRestoringSession] = useState(() => Boolean(getAuthToken()) && !savedUser);
  const [sessionRestoreError, setSessionRestoreError] = useState<string | null>(null);
  const [sessionRestoreAttempt, setSessionRestoreAttempt] = useState(0);

  // Student Statistics & User-Specific State
  const [streak, setStreak] = useState<number>(0);
  const [points, setPoints] = useState<number>(0);
  const [completedLessonsCount, setCompletedLessonsCount] = useState<number>(0);
  const [studentResults, setStudentResults] = useState<StudentResultsData | null>(null);
  const [studentResultsError, setStudentResultsError] = useState<string | null>(null);
  const [studentResultsLoading, setStudentResultsLoading] = useState(false);
  const [videoLessons, setVideoLessons] = useState<VideoLesson[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [pendingSubmissions, setPendingSubmissions] = useState<PendingSubmission[]>([]);
  const [recommendationHistory, setRecommendationHistory] = useState<AdaptiveRecommendation[]>([]);
  const [activeRecommendation, setActiveRecommendation] = useState<AdaptiveRecommendation | null>(null);
  const [monitoringRequests, setMonitoringRequests] = useState<MonitoringRequest[]>([]);
  const [monitoringRequestsError, setMonitoringRequestsError] = useState<string | null>(null);

  const resetAllUserState = useCallback(() => {
    setAuthToken('');
    clearSessionUser();
    setCurrentUser(null);
    setPersona('public');
    setStudentResults(null);
    setStudentResultsError(null);
    setStudentResultsLoading(false);
    setStreak(0);
    setPoints(0);
    setCompletedLessonsCount(0);
    setNotifications([]);
    setPendingSubmissions([]);
    setRecommendationHistory([]);
    setActiveRecommendation(null);
    setMonitoringRequests([]);
    setMonitoringRequestsError(null);
    setVideoLessons(OOP_COURSE_LESSONS.map(applyOopLessonCitation));
  }, []);

  const handleLogout = useCallback(() => {
    setShowLogoutConfirm(false);
    resetAllUserState();
    setAuthMode(null);
  }, [resetAllUserState]);

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = localStorage.getItem('oophub_theme');
      return (saved as 'light' | 'dark') || 'light';
    } catch {
      return 'light';
    }
  });

  useEffect(() => {
    localStorage.setItem('oophub_theme', theme);
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [theme]);

  useEffect(() => {
    const applyLessons = (lessons: VideoLesson[]) => {
      const lessonsWithCitations = (lessons || []).map(applyOopLessonCitation);
      setVideoLessons(lessonsWithCitations);
    };

    const loadFallbackLessons = () => {
      applyLessons(OOP_COURSE_LESSONS);
    };

    appApi.health().catch(error => {
      console.warn('Backend health check failed:', error);
    });

    appApi.getLessons()
      .then(response => {
        const backendLessons = Array.isArray(response) ? response : (response as any).data;
        if (!Array.isArray(backendLessons) || backendLessons.length === 0) {
          loadFallbackLessons();
          return;
        }
        const oopBackendLessons = backendLessons.filter((lesson: any) => {
          const id = String(lesson?.id || '').toLowerCase();
          const courseId = String(lesson?.courseId || lesson?.course_id || '').toLowerCase();
          return !id.startsWith('swing_lesson_') && courseId !== 'java_swing';
        });
        if (oopBackendLessons.length === 0) {
          loadFallbackLessons();
          return;
        }
        const normalizedLessons = oopBackendLessons.map((lesson: any) => {
          const fallback = OOP_COURSE_LESSONS.find(item => item.id === lesson.id);
          const rawBackendVideoUrl = lesson.videoUrl || lesson.video_url || '';
          const isPrivateApi = rawBackendVideoUrl.startsWith('/api/');
          const backendVideoUrl = isPrivateApi
            ? `${API_BASE_URL}${rawBackendVideoUrl}`
            : rawBackendVideoUrl;
          const isHosted = backendVideoUrl.startsWith('http://') || backendVideoUrl.startsWith('https://');
          const cloudinaryUrl = lessonVideos.oop[lesson.id as keyof typeof lessonVideos.oop]?.secureUrl;
          const finalVideoUrl = isPrivateApi
            ? backendVideoUrl
            : (isHosted ? backendVideoUrl : (cloudinaryUrl || fallback?.videoUrl || backendVideoUrl));

          return {
            ...fallback,
            ...lesson,
            id: lesson.id,
            videoUrl: finalVideoUrl,
            duration: lesson.duration || fallback?.duration || ''
          } as VideoLesson;
        });
        applyLessons(normalizedLessons);
      })
      .catch(error => {
        console.warn('Backend lessons check failed:', error);
        loadFallbackLessons();
      });
  }, [currentUser?.id]);

  useEffect(() => {
    const token = getAuthToken();
    if (!token || persona === 'public') return;

    userApi.listUsers(token)
      .then(response => {
        const students = response.data.filter(user => user.role === 'student');
        setLeaderboardUsers(prev => {
          const registered = students.map((user, index) => {
            const saved = prev.find(entry => normalizeRosterName(entry.name) === normalizeRosterName(user.name));
            return {
              rank: index + 1,
              name: currentUser && (user.id === currentUser.id || user.email === currentUser.email) ? `${user.name} (You)` : user.name,
              points: saved?.points ?? 0,
              badges: saved?.badges ?? [],
              streak: saved?.streak ?? 0,
              isCurrentUser: currentUser ? user.id === currentUser.id || user.email === currentUser.email : false,
              avatar: user.avatar || saved?.avatar,
              trend: saved?.trend || 'stable'
            };
          });
          const missingSaved = prev.filter(entry =>
            !registered.some(user => normalizeRosterName(user.name) === normalizeRosterName(entry.name))
          );
          return rankLeaderboard([...registered, ...missingSaved]);
        });
      })
      .catch(error => {
        console.warn('Unable to load registered users from backend:', error);
      });

    if (persona === 'teacher') {
      practiceApi.listChallenges()
        .catch(error => console.warn('Unable to load practice activities from backend:', error));
    }
  }, [currentUser?.email, currentUser?.id, persona]);

  useEffect(() => {
    if (persona === 'public') return;


    try {
      localStorage.setItem(SESSION_VIEW_KEY, JSON.stringify({
        persona,
        studentTab,
        teacherTab,
      }));
    } catch {
      // Navigation still works for this render when persistence is unavailable.
    }
  }, [persona, studentTab, teacherTab]);
  useEffect(() => {
    if (currentUser) {
      persistSessionUser(currentUser);
      setIsRestoringSession(false);
      setSessionRestoreError(null);
      return;
    }

    const token = getAuthToken();
    if (!token) {
      setIsRestoringSession(false);
      setSessionRestoreError(null);
      return;
    }

    let isCancelled = false;
    setIsRestoringSession(true);
    setSessionRestoreError(null);

    authApi.me(token)
      .then(response => {
        if (isCancelled) return;

        if ((response.user.role as string) === 'admin') {
          throw new Error('Administrator accounts are no longer available.');
        }

        const restoredUser: AuthenticatedUser = {
          ...response.user,
          role: response.user.role as Persona,
          accountSource: response.user.accountSource ?? ('custom'),
          token
        };

        persistSessionUser(restoredUser);
        setCurrentUser(restoredUser);
        setPersona(restoredUser.role);
        setSessionRestoreError(null);
      })
      .catch((error: any) => {
        if (isCancelled) return;
        console.warn('Session restore failed:', error);
        if (error?.status === 401) {
          // Token is genuinely invalid or expired on backend
          resetAllUserState();
          setSessionRestoreError(null);
        } else {
          // Network errors, timeouts, or 500s during cold-start must NOT destroy session
          setSessionRestoreError(
            error?.message || 'Unable to connect to the server. The backend may be starting up.'
          );
        }
      })
      .finally(() => {
        if (!isCancelled) setIsRestoringSession(false);
      });

    return () => {
      isCancelled = true;
    };
  }, [currentUser, sessionRestoreAttempt, resetAllUserState]);

  // Intercept 401/403 expired sessions from apiRequest and redirect to login
  useEffect(() => {
    const handleAuthExpired = (event: Event) => {
      const customEvent = event as CustomEvent;
      console.warn('[Auth] Session expired or unauthorized, automatically redirecting to login:', customEvent.detail);
      resetAllUserState();
      setAuthMode('login');
    };
    window.addEventListener('oophub:auth-expired', handleAuthExpired);
    return () => {
      window.removeEventListener('oophub:auth-expired', handleAuthExpired);
    };
  }, []);

  useEffect(() => {
    if (!currentUser || !getAuthToken()) {
      setActiveRecommendation(null);
      setRecommendationHistory([]);
      return;
    }
    const studentId = currentUser.role === 'student' ? getCanonicalStudentId(currentUser) : undefined;
    recommendationApi.list(studentId)
      .then(response => {
        const localHistory = getRecommendationHistory(studentId);
        const merged = [...response.data, ...localHistory]
          .filter((item, index, arr) => arr.findIndex(other => other.id === item.id) === index)
          .slice(0, 100);
        const currentUserHistory = currentUser.role === 'student'
          ? merged.filter(item => recommendationBelongsToStudent(item, currentUser))
          : merged;
        setRecommendationHistory(currentUserHistory);
        setActiveRecommendation(currentUserHistory[0] || null);
      })
      .catch(error => {
        console.warn('Unable to load adaptive recommendation history from backend:', error);
        const localHistory = getRecommendationHistory(studentId);
        const currentUserHistory = currentUser.role === 'student'
          ? localHistory.filter(item => recommendationBelongsToStudent(item, currentUser))
          : localHistory;
        setRecommendationHistory(currentUserHistory);
        setActiveRecommendation(currentUserHistory[0] || null);
      });
  }, [currentUser?.id, currentUser?.role, currentUser?.userId, currentUser?.email]);

  const refreshStudentResults = async (user: AuthenticatedUser | null = currentUser) => {
    if (!user || user.role !== 'student') return;
    setStudentResultsLoading(true);
    setStudentResultsError(null);
    try {
      const activeToken = user.token || getAuthToken();
      const response = await progressApi.getStudentResults(getCanonicalStudentId(user), activeToken);
      setStudentResults(response.data);
      setCompletedLessonsCount(response.data.completedLessons);
      setPoints(response.data.overallProgress);
    } catch (error: any) {
      console.warn('Unable to refresh current student progress:', {
        endpoint: error?.endpoint || `/api/student-results/${encodeURIComponent(getCanonicalStudentId(user))}`,
        status: error?.status ?? (error?.name === 'TypeError' ? 'Network/CORS Error' : 'Unknown'),
        message: error?.message,
        body: error?.body ?? null
      });
      setStudentResultsError('Unable to load authoritative progress from the backend.');
    } finally {
      setStudentResultsLoading(false);
    }
  };

  const [leaderboardUsers, setLeaderboardUsers] = useState<LeaderboardUser[]>(() =>
    rankLeaderboard(readStoredJson<LeaderboardUser[]>(LEADERBOARD_KEY, []))
  );

  useEffect(() => {
    if (leaderboardUsers.length > 0) saveStoredJson(LEADERBOARD_KEY, leaderboardUsers);
  }, [leaderboardUsers]);

  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key === LEADERBOARD_KEY) {
        setLeaderboardUsers(rankLeaderboard(readStoredJson<LeaderboardUser[]>(LEADERBOARD_KEY, [])));
      }
      if (event.key === STUDENT_PROGRESS_KEY) {
        setLeaderboardUsers(prev => [...prev]);
      }
      if (event.key === 'oophub_monitoring_requests') {
        setMonitoringRequests(readStoredJson<MonitoringRequest[]>('oophub_monitoring_requests', []));
      }
    };

    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  useEffect(() => {
    if (!currentUser) {
      setNotifications([]);
      return;
    }
    let cancelled = false;
    notificationApi.list()
      .then(response => {
        if (!cancelled) setNotifications(response.data);
      })
      .catch(error => {
        if (!cancelled) console.warn('Unable to load notifications from backend:', error);
      });
    const streamUrl = notificationApi.streamUrl();
    const source = new EventSource(streamUrl);
    source.onmessage = event => {
      try {
        const payload = JSON.parse(event.data);
        if (payload.type === 'notification' && payload.notification) {
          setNotifications(prev => [payload.notification, ...prev.filter(item => item.id !== payload.notification.id)]);
        }
      } catch (error) {
        console.warn('Unable to parse notification stream event:', error);
      }
    };
    source.onerror = () => {
      source.close();
    };
    const pollId = window.setInterval(() => {
      notificationApi.list()
        .then(response => setNotifications(response.data))
        .catch(error => console.warn('Unable to poll notifications from backend:', error));
    }, 15000);
    return () => {
      cancelled = true;
      source.close();
      window.clearInterval(pollId);
    };
  }, [currentUser?.id, currentUser?.token]);

  useEffect(() => {
    if (!currentUser || !['teacher', 'student'].includes(currentUser.role)) return;
    let cancelled = false;
    const activeToken = currentUser.token || getAuthToken();
    const fetchPromise = currentUser.role === 'teacher'
      ? practiceApi.listSubmissions(activeToken)
      : practiceApi.listMine(activeToken);

    fetchPromise
      .then(response => {
        if (!cancelled) setPendingSubmissions((response?.data || []).map(practiceSubmissionRowToPending));
      })
      .catch(error => {
        if (!cancelled) console.warn('Unable to load Practice IDE submissions from backend:', error);
      });
    return () => {
      cancelled = true;
    };
  }, [currentUser?.role, currentUser?.token]);

  useEffect(() => {
    // Students must load their own pending teacher invitations as well as
    // Teachers and students load the requests relevant to their account.
    if (!currentUser || !['teacher', 'student'].includes(currentUser.role)) {
      setMonitoringRequests([]);
      setMonitoringRequestsError(null);
      return;
    }
    setMonitoringRequestsError(null);
    monitoringApi.list()
      .then(response => {
        if (!Array.isArray(response.data)) throw new Error('Invitation service returned an invalid response.');
        setMonitoringRequests(response.data);
      })
      .catch(error => {
        console.warn('Unable to load monitoring relationships from backend:', error);
        setMonitoringRequestsError(error instanceof Error ? error.message : 'Unable to load teacher invitations.');
      });
  }, [currentUser?.id, currentUser?.role, currentUser?.token]);

  // Video Management & Progress Handlers
  const addNotification = (title: string, message: string, type: string) => {
    const newNotif: NotificationItem = {
      id: `notif_${Date.now()}`,
      title,
      message,
      timestamp: new Date().toISOString(),
      isRead: false,
      type
    };
    setNotifications(prev => [newNotif, ...prev]);
  };

  const handleMarkNotificationRead = (id: string) => {
    notificationApi.markRead(id)
      .then(response => setNotifications(prev => prev.map(item => item.id === id ? response.data : item)))
      .catch(error => console.warn('Unable to mark notification as read:', error));
  };

  const handleMarkAllNotificationsRead = () => {
    notificationApi.markAllRead()
      .then(() => setNotifications(prev => prev.map(item => ({ ...item, isRead: true }))))
      .catch(error => console.warn('Unable to mark all notifications as read:', error));
  };

  const publishRecommendation = (recommendation: AdaptiveRecommendation) => {
    const next = storeRecommendation(recommendation);
    setRecommendationHistory(next);
    setActiveRecommendation(recommendation);
    recommendationApi.save(recommendation).catch(error => {
      console.warn('Unable to sync adaptive recommendation with backend:', error);
    });
  };

  const handleUploadVideo = (video: VideoLesson) => {
    setVideoLessons(prev => {
      const next = [...prev, video];
      localStorage.setItem('oophub_video_lessons', JSON.stringify(next));
      return next;
    });
    addNotification(
      `New Video: ${video.title} 🎥`,
      `A new lesson has been added to "${video.module}" in the syllabus.`,
      'upload'
    );
  };

  const handleEditVideo = (updatedVideo: VideoLesson) => {
    setVideoLessons(prev => {
      const next = prev.map(l => l.id === updatedVideo.id ? updatedVideo : l);
      localStorage.setItem('oophub_video_lessons', JSON.stringify(next));
      return next;
    });
    addNotification(
      `Video updated: ${updatedVideo.title} 🔄`,
      `The video contents and details for "${updatedVideo.title}" have been updated by your instructor.`,
      'update'
    );
  };

  const handleArchiveVideo = (id: string) => {
    setVideoLessons(prev => {
      const next = prev.map(l => l.id === id ? { ...l, isArchived: !l.isArchived } : l);
      localStorage.setItem('oophub_video_lessons', JSON.stringify(next));
      return next;
    });

  };

  const handleDeleteVideo = (id: string) => {
    setVideoLessons(prev => {
      const next = prev.filter(l => l.id !== id);
      localStorage.setItem('oophub_video_lessons', JSON.stringify(next));
      return next;
    });
  };

  const handleUpdateVideoSequence = (id: string, newSeq: number) => {
    setVideoLessons(prev => {
      const next = prev.map(l => l.id === id ? { ...l, sequence: newSeq } : l);
      localStorage.setItem('oophub_video_lessons', JSON.stringify(next));
      return next;
    });
  };

  const handleUpdateVideoProgress = (videoId: string, progress: number) => {
    const userEmail = currentUser?.email || 'student@oophub.edu';
    void refreshStudentResults();
    // VideoTutorials persists first and then reports the local UI event. Re-read
    // once the write has had a chance to commit so dashboard evidence is current.
    window.setTimeout(() => { void refreshStudentResults(); }, 500);
    setVideoLessons(prev => {
      const next = prev.map(video => {
        if (video.id !== videoId) return video;
        
        const prevProgress = video.progressPercent || 0;
        const nextProgress = Math.max(prevProgress, progress);
        const videoRequirementCompleted = nextProgress >= 95;
        
        let completed = [...(video.completedStudents || [])];
        let inProgress = [...(video.inProgressStudents || [])];
        let notStarted = [...(video.notStartedStudents || [])];
        
        notStarted = notStarted.filter(s => s !== userEmail);
        
        if (nextProgress >= 95) {
          if (!completed.includes(userEmail)) completed.push(userEmail);
          inProgress = inProgress.filter(s => s !== userEmail);
        } else if (nextProgress > 0) {
          if (!inProgress.includes(userEmail)) inProgress.push(userEmail);
          completed = completed.filter(s => s !== userEmail);
        }
        
        const updatedVideo = {
          ...video,
          video_completed: videoRequirementCompleted || Boolean(video.video_completed),
          progressPercent: nextProgress,
          status: (videoRequirementCompleted ? 'active' : video.status) as any,
          completedStudents: completed,
          inProgressStudents: inProgress,
          notStartedStudents: notStarted,
          views: videoRequirementCompleted ? (video.views || 0) + 1 : (video.views || 0)
        };

        if (videoRequirementCompleted && (video.progressPercent ?? 0) < 95) {
          setPoints(p => p + 100);
          addNotification(
            `Assessment Unlocked! 🔓`,
            `The video requirement for "${video.title}" is complete. Pass its assessment to unlock practice.`,
            'unlock'
          );
          
          if (video.unlockedAssessmentId) {
            addNotification(
              `Quiz Assessment Unlocked! 🔓`,
              `You have unlocked the quiz assessment linked to "${video.title}".`,
              'unlock'
            );
          }
          
        }

        return updatedVideo;
      });
      return next;
    });
  };

  // Utility to lookup a student by email/ID
  const findStudentByEmailOrId = async (query: string) => {
    const normalized = query.trim().toLowerCase();
    
    // 1. Check default demo student
    if ('dmitry@oophub.edu' === normalized || 'stu-0001' === normalized) {
      return { name: 'Dmitry Vance (Alex Mercer)', email: 'dmitry@oophub.edu', userId: 'STU-0001' };
    }
    
    // 2. Check other mock students
    const mockStudents = [
      { name: 'S. Rodriguez', email: 'rodriguez@oophub.edu', userId: 'STU-0002' },
      { name: 'Dmitry Volkov', email: 'volkov@oophub.edu', userId: 'STU-0003' },
      { name: 'J. Chen', email: 'chen@oophub.edu', userId: 'STU-0004' },
      { name: 'Elena Rossi', email: 'rossi@oophub.edu', userId: 'STU-0005' },
      { name: 'Liam Hughes', email: 'hughes@oophub.edu', userId: 'STU-0006' }
    ];
    const matched = mockStudents.find(s => s.email.toLowerCase() === normalized || s.userId.toLowerCase() === normalized);
    if (matched) return matched;
    
    // 3. Check custom users in localStorage
    try {
      const saved = localStorage.getItem('oophub_users');
      if (saved) {
        const users = JSON.parse(saved);
        const found = users.find((u: any) => u.role === 'student' && (u.email.toLowerCase() === normalized || (u.userId && u.userId.toLowerCase() === normalized)));
        if (found) {
          return { name: found.name, email: found.email, userId: found.userId || 'STU-CUSTOM' };
        }
      }
    } catch {}

    // 4. Check registered backend users so deployed accounts can be invited.
    try {
      const response = await userApi.listUsers(currentUser?.token);
      const found = response.data.find((user: AuthenticatedUser) => {
        if (user.role !== 'student') return false;
        const email = user.email?.toLowerCase();
        const publicId = user.userId?.toLowerCase();
        const dbId = user.id?.toLowerCase();
        const studentNumber = user.studentNumber?.toLowerCase();
        return email === normalized || publicId === normalized || dbId === normalized || studentNumber === normalized;
      });

      if (found) {
        return {
          name: found.name,
          email: found.email,
          userId: found.userId || found.studentNumber || found.id || 'STU-CUSTOM'
        };
      }
    } catch (error) {
      console.warn('Unable to search backend users for monitoring invitation:', error);
    }
    
    return null;
  };

  // Connection actions
  const handleSendMonitoringRequest = async (studentEmailOrId: string) => {
    if (!currentUser) return { success: false, message: 'Not authenticated' };
    
    const found = await findStudentByEmailOrId(studentEmailOrId);
    if (!found) {
      return { success: false, message: `No student found with Email or ID: "${studentEmailOrId}"` };
    }
    
    const existing = monitoringRequests.find(
      req => req.teacherEmail.toLowerCase() === currentUser.email.toLowerCase() &&
             req.studentEmail.toLowerCase() === found.email.toLowerCase()
    );
    
    if (existing) {
      if (existing.status === 'accepted') {
        return { success: false, message: `You are already monitoring ${found.name}.` };
      }
      if (existing.status === 'pending') {
        return { success: false, message: `A pending request is already sent to ${found.name}.` };
      }
      // If rejected, allow re-sending by transitioning back to pending
      const response = await monitoringApi.update(existing.id, 'pending');
      setMonitoringRequests(prev => prev.map(r => r.id === existing.id ? response.data : r));
      return { success: true, message: `Re-sent monitoring request to ${found.name}.` };
    }
    
    const response = await monitoringApi.create(found.userId || found.email);
    setMonitoringRequests(prev => [response.data, ...prev]);
    return { success: true, message: `Monitoring request successfully sent to ${found.name}!` };
  };

  const handleRemoveMonitoringConnection = async (requestId: string) => {
    await monitoringApi.update(requestId, 'rejected');
    setMonitoringRequests(prev => prev.map(req => req.id === requestId ? { ...req, status: 'rejected' } : req));
  };

  const handleAcceptMonitoringRequest = async (requestId: string) => {
    const response = await monitoringApi.update(requestId, 'accepted');
    setMonitoringRequests(prev => prev.map(req => req.id === requestId ? { ...req, ...response.data } : req));
  };

  const handleRejectMonitoringRequest = async (requestId: string) => {
    const response = await monitoringApi.update(requestId, 'rejected');
    setMonitoringRequests(prev => prev.map(req => req.id === requestId ? { ...req, ...response.data } : req));
  };


  useEffect(() => {
    if (currentUser?.role !== 'student') {
      setStudentResults(null);
      setStudentResultsError(null);
      setStudentResultsLoading(false);
      return;
    }
    const studentId = getCanonicalStudentId(currentUser);
    let cancelled = false;
    STUDENT_STORAGE_KEYS.filter(k => k !== SESSION_USER_KEY && k !== SESSION_VIEW_KEY && k !== 'oophub_current_user_id')
      .forEach(key => localStorage.removeItem(key));
    setStudentResults(null);
    setStreak(0);
    setPoints(0);
    setCompletedLessonsCount(0);
    const activeToken = currentUser.token || getAuthToken();
    progressApi.getStudentResults(studentId, activeToken)
      .then(response => {
        if (cancelled) return;
        setStudentResults(response.data);
        setStudentResultsError(null);
        setCompletedLessonsCount(response.data.completedLessons);
        setPoints(response.data.overallProgress);
      })
      .catch((error: any) => {
        if (!cancelled) {
          console.error('Unable to load current student dashboard progress:', {
            endpoint: error?.endpoint || `/api/student-results/${encodeURIComponent(studentId)}`,
            status: error?.status ?? (error?.name === 'TypeError' ? 'Network/CORS Error' : 'Unknown'),
            message: error?.message,
            body: error?.body ?? null
          });
          setStudentResultsError('Unable to load authoritative progress from the backend.');
        }
      })
      .finally(() => {
        if (!cancelled) setStudentResultsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [currentUser?.id, currentUser?.userId, currentUser?.email, currentUser?.role, currentUser?.token]);

  // Core functions to interactively link dashboards together
  
  // 1. When student compiles and submits vehicle code
  const handleStudentSubmitCode = (submission: PracticeSubmission) => {
    // Identify target lesson ID from submission or challenge
    const submittedLessonId = submission.lessonId ||
      (submission.challengeId && PRACTICE_CHALLENGES.find(c => c.id === submission.challengeId)?.lessonId) ||
      '';

    const isSuccessfulSubmission = Boolean(
      (submission.compileStatus === 'success' || (submission.score && submission.score >= 70)) &&
      !submission.remedialRequired
    );

    // 1. Update videoLessons array dynamically using the active ordered list
    setVideoLessons(prevLessons => {
      const targetIndex = prevLessons.findIndex(l => l.id === submittedLessonId);
      if (targetIndex === -1) return prevLessons;

      const nextLesson = targetIndex < prevLessons.length - 1 ? prevLessons[targetIndex + 1] : null;

      const updated = prevLessons.map((lesson, idx) => {
        if (lesson.id === submittedLessonId) {
          const videoDone = Boolean(lesson.video_completed);
          const assessmentPassed = Boolean(lesson.assessment_passed);
          const practiceDone = isSuccessfulSubmission || Boolean(lesson.practice_completed);
          const isComplete = videoDone && assessmentPassed && practiceDone;
          return {
            ...lesson,
            practice_submitted: true,
            status: isComplete ? ('completed' as const) : lesson.status
          };
        }
        if (nextLesson && lesson.id === nextLesson.id && isSuccessfulSubmission) {
          return {
            ...lesson,
            status: lesson.status === 'completed' ? ('completed' as const) : ('active' as const)
          };
        }
        return lesson;
      });
      return updated;
    });

    // 2. Update studentResults in parent state
    setStudentResults(prevResults => {
      if (!prevResults) return prevResults;
      const oopTopics = prevResults.oopTopics || [];
      const targetIndex = oopTopics.findIndex(t => t.id === submittedLessonId);
      const nextTopic = (targetIndex !== -1 && targetIndex < oopTopics.length - 1) ? oopTopics[targetIndex + 1] : null;

      const nextTopics = oopTopics.map((topic, idx) => {
        if (topic.id === submittedLessonId) {
          const videoDone = Boolean(topic.videoCompleted);
          const quizPassed = Boolean(topic.quizPassed);
          const practiceDone = isSuccessfulSubmission || Boolean((topic as any).practiceCompleted);
          const isComplete = videoDone && quizPassed && practiceDone;
          return {
            ...topic,
            practice_submitted: true,
            practiceSubmitted: true,
            practiceCompleted: practiceDone,
            lessonCompleted: isComplete
          };
        }
        if (nextTopic && topic.id === nextTopic.id && isSuccessfulSubmission) {
          return {
            ...topic,
            lessonUnlocked: true,
            accessReason: null
          };
        }
        return topic;
      });

      const completedCount = nextTopics.filter(t => t.lessonCompleted).length;
      return {
        ...prevResults,
        oopTopics: nextTopics,
        completedLessons: completedCount
      };
    });

    void refreshStudentResults();

    // Append new active row inside Instructor queue review pending
    const newSub = practiceSubmissionToPending(submission);

    setPendingSubmissions(prev => [newSub, ...prev.filter(item => item.id !== newSub.id)]);

    addNotification(
      isSuccessfulSubmission ? 'Practice Passed! 🚀' : 'Practice Submitted',
      isSuccessfulSubmission
        ? `${submission.challengeTitle} practice passed! The next lesson is now unlocked.`
        : `${submission.challengeTitle} was submitted. Review any issues to unlock the next lesson.`,
      isSuccessfulSubmission ? 'unlock' : 'submission'
    );
  };

  // 2. After every diagnostic MCQ attempt, run the rule-based recommendation engine.
  const handleCorrectAnswerAdded = (xpAward: number, attempt: {
    assessmentId: string;
    lessonId: string;
    percentage: number;
    passed: boolean;
    attemptNumber: number;
  }) => {
    void refreshStudentResults();
    if (attempt.passed && attempt.lessonId) {
      setVideoLessons(prev => prev.map(l => l.id === attempt.lessonId ? { ...l, assessment_passed: true } : l));
    }
    if (xpAward > 0) setPoints(prev => prev + xpAward);
    setStreak(prev => prev + 1);

    const lesson = OOP_COURSE_LESSONS.find(item => item.id === attempt.lessonId);
    const recommendation = generateRuleBasedRecommendation({
      studentId: currentUser?.id || currentUser?.userId || currentUser?.email || 'student-local',
      studentName: currentUser?.name || 'Student',
      lessonId: attempt.lessonId,
      currentTopic: lesson?.topic || lesson?.title || 'OOP Topic',
      trigger: 'Quiz Score',
      videoCompleted: true,
      quizScore: attempt.percentage,
      quizAttempts: attempt.attemptNumber,
      progressPercentage: studentResults?.overallProgress ?? 0
    });
    publishRecommendation(recommendation);

    addNotification(
      `Coding Exercises Unlocked! 🔓`,
      recommendation.summary,
      'unlock'
    );
  };

  // 3. When teacher drafts score reviews inside Instructor grading panels
  const handleGradeSubmission = async (submissionId: string, gradeScore: number, feedbackNotes: string, remedialRequired = false) => {
    const response = await practiceApi.gradeSubmission(submissionId, { grade: gradeScore, feedback: feedbackNotes, remedialRequired });
    const refreshed = await practiceApi.listSubmissions();
    const refreshedData = Array.isArray(refreshed?.data) ? refreshed.data : [];
    const updated = refreshedData.map(practiceSubmissionRowToPending).find(submission => submission.id === submissionId);
    if (!updated) throw new Error('Grade was saved, but the updated submission could not be reloaded.');
    setPendingSubmissions(refreshedData.map(practiceSubmissionRowToPending));

    // If grading the current student's submission, sync the incentive immediately.
    const targetSub = pendingSubmissions.find(s => s.id === submissionId);
    if (targetSub && targetSub.studentName.includes('(You)')) {
      setPoints(prev => prev + 100); // Incentive
    }
    return updated;
  };

  const handleReopenPracticeSubmission = async (submissionId: string) => {
    const response = await practiceApi.reopenSubmission(submissionId);
    const updated = practiceSubmissionRowToPending(response.data);
    setPendingSubmissions(prev => [updated, ...prev.filter(s => s.id !== submissionId)]);
    return updated;
  };

  // Switcher trigger paths
  const handleEnterStudentView = () => {
    setPersona('student');
    setStudentTab('dashboard');
  };

  const [selectedLessonId, setSelectedLessonId] = useState<string | null>(null);

  const handleDirectNavigation = (view: StudentSubView, lessonId?: string) => {
    if (lessonId) {
      setSelectedLessonId(lessonId);
    }
    setStudentTab(view);
  };

  // Retrieve count of pending reviews for floating badge alerts
  const needsGradingCount = pendingSubmissions.filter(s => ['pending', 'pending_review', 'submitted'].includes(s.status) || ['pending', 'pending_review', 'submitted'].includes(s.reviewStatus || '')).length;
  const displayUser: AuthenticatedUser = currentUser ?? {
    name: persona === 'teacher' ? 'Teacher User' : 'Student User',
    email: persona === 'teacher' ? 'teacher@oophub.edu' : 'student@oophub.edu',
    role: persona === 'teacher' ? 'teacher' : 'student',
    accountSource: 'custom',
    userId: persona === 'teacher' ? 'TEA-0000' : 'STU-0000',
    registrationDate: '2026-06-01T00:00:00.000Z',
    accountStatus: 'Active',
    studentNumber: '2026-0000',
    course: 'BS Information Technology',
    yearLevel: '3rd Year',
    section: 'IT-3A',
    programStatus: 'Regular',
    employeeId: 'EMP-0000',
    department: 'College of Computer Studies',
    specialization: 'Object-Oriented Programming',
    assignedCourses: 'OOP 101, Advanced Java',
    onlineStatus: 'online',
    avatar: ''
  };

  const studentVisibleLeaderboardUsers = getTeacherScopedLeaderboard(leaderboardUsers, currentUser, monitoringRequests);
  const teacherVisibleLeaderboardUsers = displayUser.role === 'teacher'
    ? rankLeaderboard(
        monitoringRequests
          .filter(req => req.teacherEmail.toLowerCase() === displayUser.email.toLowerCase() && req.status === 'accepted')
          .map(req => {
            const snapshot = getProgressSnapshotForRequest(req);
            return snapshot
              ? progressToLeaderboardUser({ ...snapshot, studentName: req.studentName }, 1)
              : progressToLeaderboardUser(ensureStudentProgress({
                  id: req.studentId,
                  userId: req.studentId,
                  email: req.studentEmail,
                  name: req.studentName
                }), 1);
          })
      )
    : getTeacherScopedLeaderboard(leaderboardUsers, displayUser, monitoringRequests);

  const TOTAL_COURSE_LESSONS = studentResults?.totalLessons || (
    ((studentResults?.oopTopics?.length || 0) + (studentResults?.swingTopics?.length || 0)) || 17
  );
  const effectiveCompletedLessonsCount = studentResults?.completedLessons ?? completedLessonsCount;
  const learningProgress = studentResults?.overallProgress ?? Math.min(100, Math.round((effectiveCompletedLessonsCount / TOTAL_COURSE_LESSONS) * 100));
  const profileMetrics = displayUser.role === 'teacher'
    ? [
        { label: 'Courses Available', value: String(OOP_COURSE_LESSONS.length), helper: 'Lessons available in the active learning path' },
        { label: 'Total Students', value: String(teacherVisibleLeaderboardUsers.length), helper: 'Students currently visible in the active cohort' },
        { label: 'Assessments Managed', value: String(INITIAL_QUESTIONS.length + pendingSubmissions.length), helper: 'Question banks and submissions under review' }
      ]
    : [
          { label: 'Completed Courses', value: effectiveCompletedLessonsCount >= TOTAL_COURSE_LESSONS ? '1' : '0', helper: 'Courses completed from the active learning path' },
          { label: 'Learning Progress', value: `${learningProgress}%`, helper: 'Progress through the full 17-lesson curriculum' },
        ];

  const handleUpdateProfile = (updates: Partial<AuthenticatedUser>) => {
    setCurrentUser(prev => {
      if (!prev) return prev;

      const updated = { ...prev, ...updates };
      persistSessionUser(updated);

      if (prev.accountSource === 'custom') {
        if (prev.id && prev.token) {
          userApi.updateProfile(prev.id, updates).catch(error => {
            console.warn('Unable to sync profile changes with backend:', error);
          });
        }

        try {
          const saved = localStorage.getItem('oophub_users');
          const usersList = saved ? JSON.parse(saved) : [];
          const nextUsers = usersList.map((stored: any) => (
            stored.email?.toLowerCase() === prev.email.toLowerCase()
              ? { ...stored, ...updates }
              : stored
          ));
          localStorage.setItem('oophub_users', JSON.stringify(nextUsers));
        } catch {
          // Profile edits remain in the active session if local storage is unavailable.
        }
      }

      return updated;
    });
  };

  const isDark = theme === 'dark';

  const sidebarWidthClass = isSidebarCollapsed ? 'md:w-20' : 'md:w-64';

  return (
    <div className={`min-h-screen flex flex-col font-sans transition-colors duration-250 ${isDark ? 'bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-800'}`} id="master-app-canvas">
      

      {/* Main Rendering Logic block depending on Persona */}
      {isRestoringSession ? (
        <main className="flex min-h-screen items-center justify-center bg-slate-50 px-6 text-center">
          <div className="space-y-3">
            <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-emerald-100 border-t-emerald-600" />
            <p className="text-sm font-bold text-slate-600">Restoring your workspace...</p>
          </div>
        </main>
      ) : sessionRestoreError && !currentUser ? (
        <main className="flex min-h-screen items-center justify-center bg-slate-50 px-6 text-center">
          <div className="max-w-md w-full bg-white rounded-2xl shadow-xl border border-slate-200 p-8 space-y-4">
            <div className="mx-auto w-12 h-12 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <h2 className="text-lg font-bold text-slate-800">Connection Interrupted</h2>
            <p className="text-sm text-slate-600">{sessionRestoreError}</p>
            <div className="pt-2 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => setSessionRestoreAttempt(prev => prev + 1)}
                className="w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm rounded-xl transition cursor-pointer"
              >
                Retry Connection
              </button>
              <button
                type="button"
                onClick={() => {
                  resetAllUserState();
                  setSessionRestoreError(null);
                  setAuthMode('login');
                }}
                className="w-full py-2 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs rounded-xl transition cursor-pointer"
              >
                Sign In with Different Account
              </button>
            </div>
          </div>
        </main>
      ) : authMode ? (
        <AuthPage 
          initialMode={authMode}
          onCancel={() => setAuthMode(null)}
          onAuthSuccess={(user) => {
            setStudentResults(null);
            setStudentResultsError(null);
            setStudentResultsLoading(false);
            setStreak(0);
            setPoints(0);
            setCompletedLessonsCount(0);
            setNotifications([]);
            setPendingSubmissions([]);
            setRecommendationHistory([]);
            setActiveRecommendation(null);
            setMonitoringRequests([]);
            setMonitoringRequestsError(null);
            setVideoLessons(OOP_COURSE_LESSONS.map(applyOopLessonCitation));

            persistSessionUser(user);
            setCurrentUser(user);
            setPersona(user.role);
            setAuthMode(null);
            if (user.role === 'student') {
              setStudentTab('dashboard');
            } else if (user.role === 'teacher') {
              setTeacherTab('dashboard');
            }
          }}
        />
      ) : persona === 'public' ? (
        <LandingPage 
          onStartLearning={() => setAuthMode('login')} 
          onSelectPersona={(p) => {
            setAuthMode('login');
          }}
          onAuthTrigger={(mode) => setAuthMode(mode)}
          theme={theme}
          setTheme={setTheme}
        />
      ) : (
        <div className="flex-grow flex flex-col md:flex-row min-h-screen">
          {/* Mobile Top Header (hidden on desktop) */}
          <div className="md:hidden flex items-center justify-between p-4 bg-slate-900 border-b border-slate-800 text-white shrink-0">
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 bg-emerald-600 rounded-lg flex items-center justify-center text-white font-bold text-sm shadow-sm">
                OOP
              </div>
              <span className="font-mono text-xs font-bold uppercase tracking-wider text-white">
                OOP Pedagogical Hub
              </span>
            </div>
            <button
              type="button"
              onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
              className="p-1.5 bg-slate-800 hover:bg-slate-700 rounded-lg text-slate-300 cursor-pointer transition"
              aria-label="Toggle navigation menu"
            >
              {isMobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>

          {/* Mobile Backdrop */}
          {isMobileMenuOpen && (
            <div 
              onClick={() => setIsMobileMenuOpen(false)}
              className="fixed inset-0 bg-black/60 z-40 md:hidden backdrop-blur-xs" 
            />
          )}

          {/* Universal Persona Sidebar Layout */}
          <aside className={`${isMobileMenuOpen ? 'flex fixed inset-y-0 left-0 z-50 w-72 shadow-2xl' : 'hidden'} md:flex md:static ${sidebarWidthClass} bg-slate-900 text-slate-300 border-r border-slate-800 flex-col shrink-0 transition-all duration-200`} id="portal-sidebar-nav">
          
            {/* Top Workspace Identity block */}
            <div className="p-5 border-b border-slate-800 flex justify-between items-center bg-slate-950/40">
              <div className={`flex items-center gap-2.5 ${isSidebarCollapsed ? 'md:justify-center md:w-full' : ''}`}>
                <div className="w-8 h-8 bg-emerald-600 rounded-lg flex items-center justify-center text-white font-bold text-lg shadow-md shrink-0">
                    {persona === 'student' ? 'S' : 'T'}
                </div>
                <div className={isSidebarCollapsed ? 'md:hidden' : ''}>
                  <h2 className="text-xs font-bold uppercase tracking-widest text-white leading-tight font-mono">
                    {persona === 'student' ? 'Student Workspace' : 'Instructor Portal'}
                  </h2>
                  <span className="text-[10px] text-slate-400 block mt-0.5 font-medium">
                    {currentUser ? currentUser.name : (persona === 'student' ? 'Alex Mercer' : 'Dr. Elena Vance')}
                  </span>
                </div>
              </div>

              {/* Mobile menus triggers */}
              <button 
                onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
                className="md:hidden p-1 bg-slate-800 rounded text-slate-300 cursor-pointer"
              >
                {isMobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => setIsSidebarCollapsed(prev => !prev)}
                className="hidden md:flex h-8 w-8 items-center justify-center rounded-lg border border-slate-800 bg-slate-900 text-slate-400 transition hover:border-emerald-500/40 hover:text-emerald-300"
                aria-label={isSidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              >
                {isSidebarCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
              </button>
            </div>

            {/* Sidebar lists */}
            <nav className={`flex-grow p-4 space-y-1.5 ${isMobileMenuOpen ? 'block' : 'hidden md:block'}`} id="sidebar-action-list">
              
              {/* STUDENT TAB LINKS */}
              {persona === 'student' && [
                { id: 'dashboard', label: 'Dashboard', icon: <Compass className="w-4 h-4" /> },
                { id: 'lessons', label: 'Lessons', icon: <BookOpen className="w-4 h-4" />, badge: String(TOTAL_COURSE_LESSONS) },
                { id: 'pretest', label: 'Pre-Test', icon: <ClipboardCheck className="w-4 h-4" /> },
                { id: 'assessments', label: 'Assessments', icon: <CheckCircle2 className="w-4 h-4" /> },
                { id: 'ide', label: 'Practice IDE', icon: <Code2 className="w-4 h-4" /> },
                { id: 'profile', label: 'Profile', icon: <UserRound className="w-4 h-4" /> },
              ].map((tab) => (
                <button
                  key={tab.id}
                  id={`side-btn-${tab.id}`}
                  onClick={() => {
                    setStudentTab(tab.id as StudentSubView);
                    setIsMobileMenuOpen(false);
                  }}
                  title={isSidebarCollapsed ? tab.label : undefined}
                  className={`w-full py-2.5 px-3.5 rounded-xl font-bold text-xs text-left cursor-pointer transition-all flex items-center justify-between gap-2.5 ${isSidebarCollapsed ? 'md:justify-center md:px-2' : ''} ${studentTab === tab.id ? 'bg-emerald-600 text-white shadow-md' : 'hover:bg-slate-800 text-slate-400'}`}
                >
                  <div className="flex items-center gap-2.5">
                    {tab.icon}
                    <span className={isSidebarCollapsed ? 'md:hidden' : ''}>{tab.label}</span>
                  </div>
                  {tab.badge && (
                    <span className={`px-1.5 py-0.2 rounded-full text-[9px] font-mono ${isSidebarCollapsed ? 'md:hidden' : ''} ${studentTab === tab.id ? 'bg-emerald-700 text-white' : 'bg-slate-800 text-slate-400'}`}>
                      {tab.badge}
                    </span>
                  )}
                </button>
              ))}

              {/* TEACHER TAB LINKS */}
              {persona === 'teacher' && [
                { id: 'dashboard', label: '👩‍🏫 Instructor Dashboard', icon: <Compass className="w-4 h-4" /> },
              ].map((tab) => (
                <button
                  key={tab.id}
                  id={`side-teacher-btn-${tab.id}`}
                  onClick={() => {
                    setTeacherTab(tab.id as TeacherSubView);
                    setIsMobileMenuOpen(false);
                  }}
                  title={isSidebarCollapsed ? tab.label : undefined}
                  className={`w-full py-2.5 px-3.5 rounded-xl font-bold text-xs text-left cursor-pointer transition-all flex items-center gap-2.5 ${isSidebarCollapsed ? 'md:justify-center md:px-2' : ''} ${teacherTab === tab.id ? 'bg-emerald-600 text-white shadow-md' : 'hover:bg-slate-800 text-slate-400'}`}
                >
                  {tab.icon}
                  <span className={isSidebarCollapsed ? 'md:hidden' : ''}>{tab.label}</span>
                </button>
              ))}

              {/* public exit shortcut */}
              <div className="pt-6 border-t border-slate-800/80 mt-6 space-y-2 block">
                <button
                  onClick={() => setTheme(prev => prev === 'light' ? 'dark' : 'light')}
                  className={`w-full py-2 px-3 rounded-lg text-slate-500 hover:text-slate-205 text-[11px] font-bold text-left cursor-pointer transition flex items-center gap-1.5 ${isSidebarCollapsed ? 'md:justify-center md:px-2' : ''}`}
                >
                  <span className={isSidebarCollapsed ? 'md:hidden' : ''}>Theme: {theme === 'light' ? 'Light' : 'Dark'}</span>
                  <span className={`hidden ${isSidebarCollapsed ? 'md:inline' : ''}`}>{theme === 'light' ? 'L' : 'D'}</span>
                </button>
                <button
                  id="side-btn-exit"
                  onClick={() => {
                    setShowLogoutConfirm(true);
                  }}
                  className={`w-full py-2 px-3 rounded-lg text-slate-500 hover:text-slate-202 text-[11px] font-bold text-left cursor-pointer transition flex items-center gap-1.5 ${isSidebarCollapsed ? 'md:justify-center md:px-2' : ''}`}
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span className={isSidebarCollapsed ? 'md:hidden' : ''}>Logout</span>
                </button>
              </div>

            </nav>

            {/* Sidebar quick status display */}
            <div className={`p-5 border-t border-slate-800 bg-slate-950/20 text-center font-mono text-[10px] text-slate-400 md:block hidden ${isSidebarCollapsed ? 'md:hidden' : ''}`}>
              <div>Pedagogical Core: <span className="text-[#10b981] font-bold">ONLINE</span></div>
              <div className="text-[9px] mt-0.5 text-slate-500">Workspace hash: aq_25556</div>
            </div>

          </aside>

          {/* Core Content canvas */}
          <main className="flex-1 p-4 pb-24 sm:p-6 md:pb-6 overflow-y-auto" id="portal-content-canvas">
            {/* Contextual status indicators */}
            {persona === 'teacher' && (
              <div className="flex justify-end mb-4">
                {persona === 'teacher' && (
                  <span className="flex items-center gap-1.5 bg-rose-50 text-rose-700 px-3 py-1.5 rounded-xl border border-rose-200 font-bold text-xs">
                    <span className="w-2 h-2 bg-rose-500 rounded-full animate-ping"></span>
                    Review Inbox ({needsGradingCount} Pending)
                  </span>
                )}
                {false && (
                  <span className="flex items-center gap-1.5 bg-slate-100 text-slate-700 px-3 py-1.5 rounded-xl border border-slate-200 font-mono text-[10.5px]">
                    ● Engine Mode: ADAPTIVE_SYNC
                  </span>
                )}
              </div>
            )}

            {/* Sub View Router rendering */}
            
            {/* STUDENT MODE VIEWS */}
            {persona === 'student' && studentTab === 'dashboard' && (
              <StudentDashboard 
                userName={currentUser?.name ?? 'Student'}
                streak={streak}
                points={points}
                completedLessonsCount={completedLessonsCount}
                onNavigateTo={handleDirectNavigation}
                currentUser={displayUser}
                monitoringRequests={monitoringRequests}
                monitoringRequestsError={monitoringRequestsError}
                onAcceptRequest={handleAcceptMonitoringRequest}
                onRejectRequest={handleRejectMonitoringRequest}
                theme={theme}
                notifications={notifications}
                onMarkNotificationRead={handleMarkNotificationRead}
                studentResults={studentResults}
                studentResultsError={studentResultsError}
                studentResultsLoading={studentResultsLoading}
              />
            )}

            {persona === 'student' && (studentTab === 'lessons' || studentTab === 'videos' || studentTab === 'swing') && (
              <LessonsPage
                currentUser={displayUser}
                lessons={videoLessons}
                onNavigateTo={handleDirectNavigation}
                onUpdateVideoProgress={handleUpdateVideoProgress}
                studentResults={studentResults}
                onSubmitCompleted={handleStudentSubmitCode}
                onUnlocked={() => addNotification('Java Swing Unlocked', 'Java Swing Programming is now available after completing OOP.', 'unlock')}
                initialTab={studentTab === 'swing' ? 'swing' : 'oop'}
                initialLessonId={selectedLessonId || undefined}
                theme={theme}
              />
            )}

            {persona === 'student' && (studentTab === 'pretest' || studentTab === 'diagnostic-results') && (
              <PreTestAssessment
                key={`pretest-${displayUser.id || displayUser.userId || displayUser.email}`}
                currentUser={displayUser}
                initialView={studentTab === 'diagnostic-results' ? 'diagnostic_results' : 'intro'}
                onNavigateTo={handleDirectNavigation}
                onFinish={() => handleDirectNavigation('diagnostic-results')}
                theme={theme}
              />
            )}

            {persona === 'student' && studentTab === 'ide' && (
              <PracticeIDE 
                key={`practice-${displayUser.id || displayUser.userId || displayUser.email}`}
                currentUser={displayUser}
                onSubmitCompleted={handleStudentSubmitCode}
                onNavigateTo={handleDirectNavigation}
                theme={theme}
                lessons={videoLessons}
                initialLessonId={selectedLessonId || undefined}
                activeRecommendation={null}
              />
            )}

            {persona === 'student' && studentTab === 'assessments' && (
              <Assessments 
                key={`assessments-${displayUser.id || displayUser.userId || displayUser.email}`}
                currentUser={displayUser}
                onNavigateTo={handleDirectNavigation}
                onCorrectAnswerAdded={handleCorrectAnswerAdded}
                lessons={videoLessons}
                activeRecommendation={activeRecommendation}
              />
            )}

            {persona === 'student' && studentTab === 'leaderboard' && (
              <Leaderboard 
                currentUser={displayUser}
              />
            )}

            {/* INSTRUCTOR TEACHER PORTAL */}
            {persona === 'teacher' && teacherTab === 'dashboard' && (
              <TeacherPortal 
                submissions={pendingSubmissions}
                onGradeSubmission={handleGradeSubmission}
                onSelectPersona={(p) => setPersona(p)}
                currentUser={displayUser}
                monitoringRequests={monitoringRequests}
                onSendRequest={handleSendMonitoringRequest}
                onRemoveConnection={handleRemoveMonitoringConnection}
                onReopenSubmission={handleReopenPracticeSubmission}
                theme={theme}
                recommendationHistory={recommendationHistory}
                leaderboardUsers={teacherVisibleLeaderboardUsers}
              />
            )}

            {/* UNIVERSAL USER PROFILE PAGE */}
            {((persona === 'student' && studentTab === 'profile') ||
              (persona === 'teacher' && teacherTab === 'profile')) && (
              <ProfilePage 
                user={displayUser}
                metrics={profileMetrics}
                onUpdateProfile={handleUpdateProfile}
              />
            )}

          </main>

        </div>
      )}

      {persona === 'student' && !authMode && (
        <nav className={`fixed inset-x-3 bottom-3 z-[95] grid grid-cols-6 rounded-lg border p-1 shadow-2xl backdrop-blur md:hidden transition-colors ${
          isDark 
            ? 'bg-slate-900/95 border-slate-800 shadow-black/40 text-slate-355' 
            : 'bg-white/95 border-slate-200 shadow-slate-200/50 text-slate-500'
        }`}>
          {[
            { id: 'dashboard', label: 'Dashboard', icon: <Compass className="w-4 h-4" /> },
            { id: 'lessons', label: 'Lessons', icon: <BookOpen className="w-4 h-4" /> },
            { id: 'pretest', label: 'Pre-Test', icon: <ClipboardCheck className="w-4 h-4" /> },
            { id: 'assessments', label: 'Assessments', icon: <CheckCircle2 className="w-4 h-4" /> },
            { id: 'ide', label: 'IDE', icon: <Code2 className="w-4 h-4" /> },
            { id: 'profile', label: 'Profile', icon: <UserRound className="w-4 h-4" /> },
          ].map(item => (
            <button
              key={item.id}
              type="button"
              onClick={() => setStudentTab(item.id as StudentSubView)}
              className={`flex min-h-14 flex-col items-center justify-center gap-1 rounded-md text-[10px] font-extrabold transition cursor-pointer ${
                studentTab === item.id
                  ? 'bg-emerald-50/50 text-emerald-600 dark:bg-emerald-950/30 dark:text-emerald-450'
                  : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400'
              }`}
            >
              {item.icon}
              <span className="max-w-full truncate">{item.label}</span>
            </button>
          ))}
        </nav>
      )}

      {/* Logout Confirmation Modal Overlay */}
      {showLogoutConfirm && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 backdrop-blur-sm animate-fade-in" id="logout-confirm-modal">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl p-6 max-w-sm w-full mx-4 space-y-4 animate-scale-in text-center">
            <div className="flex flex-col items-center space-y-2">
              <div className="w-12 h-12 bg-rose-50 rounded-full flex items-center justify-center text-rose-600 border border-rose-100">
                <LogOut className="w-6 h-6 animate-pulse" />
              </div>
              <h3 className="text-base font-extrabold text-slate-900">Are you sure?</h3>
              <p className="text-xs text-slate-500 font-medium">You will be logged out of your current session.</p>
            </div>
            
            <div className="flex gap-3 pt-2">
              <button
                id="logout-confirm-no"
                onClick={() => setShowLogoutConfirm(false)}
                className="flex-1 py-2.5 border border-slate-250 hover:border-slate-350 text-slate-700 hover:bg-slate-50 rounded-xl font-bold text-xs transition cursor-pointer select-none"
              >
                No
              </button>
              <button
                id="logout-confirm-yes"
                onClick={handleLogout}
                className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-xl transition shadow-md shadow-rose-100 cursor-pointer select-none"
              >
                Yes
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}



