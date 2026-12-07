import type {
  Store,
  Owned,
  DemoRuleSet,
  DemoRuleCategory,
  DemoClaim,
  DemoLedgerEntry,
} from "../demo";
import type { Fields, Role, User } from "../data";
export const demoKey = "certrack.demo.v4";
const instituteNames = ["DSATM"];
const courses = [
  ["CS50x", "Harvard University", "Programming", "https://cs50.harvard.edu/x/"],
  [
    "Learn web development",
    "MDN",
    "Web development",
    "https://developer.mozilla.org/en-US/docs/Learn_web_development",
  ],
  [
    "Machine Learning Crash Course",
    "Google",
    "Data science",
    "https://developers.google.com/machine-learning/crash-course",
  ],
  [
    "Intro to SQL",
    "Kaggle",
    "Data science",
    "https://www.kaggle.com/learn/intro-to-sql",
  ],
  [
    "Responsive Web Design",
    "freeCodeCamp",
    "Web development",
    "https://www.freecodecamp.org/learn/",
  ],
  [
    "Git foundations",
    "GitHub Skills",
    "Programming",
    "https://skills.github.com/",
  ],
  [
    "Python basics",
    "Python Software Foundation",
    "Programming",
    "https://docs.python.org/3/tutorial/",
  ],
  [
    "Accessibility fundamentals",
    "W3C",
    "Web development",
    "https://www.w3.org/WAI/fundamentals/",
  ],
  [
    "AlgoRave Hackathon",
    "Dept. of CSE(AI), DSATM",
    "Programming",
    "https://unstop.com/",
  ],
  [
    "TechFusion HackVerse",
    "Dept. of CSE (IoT & Cybersecurity), DSATM",
    "Cybersecurity",
    "https://unstop.com/",
  ],
  [
    "Cypher Quest '26",
    "Dept. of AI & ML, DSATM",
    "AI & ML",
    "https://unstop.com/",
  ],
  [
    "NSS Rural Outreach Drive",
    "NSS Unit, DSATM",
    "Community & NSS",
    "https://nss.gov.in/",
  ],
];

// Top recurring and notable DSATM students from the dataset: [name, usn, semester, branch]
const studentRecords: [string, string, string, string][] = [
  ["Neha Mruthunjaya Manashetty", "1DT23CG030", "VI", "CSE"],
  ["Akash Singh J", "1DT22CG005", "VII", "CSE"],
  ["Ananya V S", "1DT23CG003", "IV", "CSE"],
  ["Neha Shenoy A", "1DT24CG025", "IV", "CSE"],
  ["Pranav Muchalum", "1DT24CG029", "IV", "CSE"],
  ["Shriya Ramesh", "1DT21CG039", "VIII", "CSE"],
  ["Iffah Aafreen", "1DT22CG016", "VII", "CSE"],
  ["Praveen Kumar M", "1DT23CG036", "VI", "CSE"],
  ["Vignesh M S", "1DT24CG053", "IV", "CSE"],
  ["Swarup D", "1DT24CG046", "IV", "CSE"],
  ["Pratiksha Savalgi", "1DT23CG035", "IV", "CSE"],
  ["Pavani D B", "1DT23CG031", "VI", "CSE"],
  ["Seedarla Johnson", "1DT23CG051", "V", "CSE"],
  ["Sanketh R Bhat", "1DT24CG038", "IV", "CSE"],
  ["Raksha B V", "1DT22CG032", "V", "CSE"],
  ["Aditya Anand", "1DT22CG002", "V", "CSE"],
  ["Bharath Rajashekar", "1DT21CG008", "VIII", "CSE"],
  ["Vedank Vansia", "1DT22CG045", "VI", "CSE"],
  ["Abhilash R Bhat", "1DT24CG002", "IV", "CSE(AI)"],
  ["Avanish Ganapathy", "1DT23CG006", "IV", "CSE"],
  ["Shalin Haldar", "1DT22CG038", "VIII", "CSE"],
  ["Taib Ahmed", "1DT23CG413", "VIII", "CSE"],
  ["Nityashree M N", "1DT24CG028", "III", "CSE"],
  ["H E Dharan Gowda", "1DT22CG013", "VI", "CSE"],
  ["Yugraj Kaushik", "1DT22CG051", "V", "CSE"],
];

// All 13 achievements of Neha Mruthunjaya Manashetty (highest recurring student in dataset)
const nehaCerts: {
  name: string;
  organization: string;
  tags: string[];
  issue_date: string;
  expiry_date?: string;
  credential_id?: string;
  trust_level: "Self-declared" | "Faculty-verified" | "Issuer-verified";
}[] = [
  {
    name: "Machine Learning, 1-month internship",
    organization: "SkillCraft Technology",
    tags: ["internship", "machine learning"],
    issue_date: "2026-03-18",
    credential_id: "SCT/FEB26/5279",
    trust_level: "Faculty-verified",
  },
  {
    name: "3-day AI Workshop: Resume Screening Tool with LangChain and AWS Bedrock",
    organization: "Innomatics Research Labs",
    tags: ["workshop", "ai", "aws"],
    issue_date: "2026-04-16",
    trust_level: "Self-declared",
  },
  {
    name: "YUVA AI for ALL",
    organization: "IndiaAI and Intellipaat",
    tags: ["course", "ai"],
    issue_date: "2026-04-12",
    credential_id: "31679-8640-340208",
    trust_level: "Faculty-verified",
  },
  {
    name: "Expert Talk: Interview Specials, Preparing DSA for Frontend",
    organization: "Pod.ai",
    tags: ["workshop", "dsa", "frontend"],
    issue_date: "2026-03-20",
    trust_level: "Self-declared",
  },
  {
    name: "Oracle Cloud Infrastructure 2025 Certified AI Foundations Associate",
    organization: "Oracle University",
    tags: ["course", "cloud", "ai"],
    issue_date: "2026-02-14",
    trust_level: "Faculty-verified",
  },
  {
    name: "Tata Quiz, Tata Imagination Challenge 2025",
    organization: "Tata Group (via Unstop)",
    tags: ["hackathon", "competition"],
    issue_date: "2025-11-15",
    trust_level: "Self-declared",
  },
  {
    name: "Adobe India Hackathon, Round 1 (MCQ + Coding)",
    organization: "Adobe (via Unstop)",
    tags: ["hackathon", "coding"],
    issue_date: "2025-09-20",
    trust_level: "Faculty-verified",
  },
  {
    name: "IP Utsav Masterclass Series",
    organization: "AICTE and MoE Innovation Cell",
    tags: ["workshop", "innovation"],
    issue_date: "2025-04-21",
    trust_level: "Self-declared",
  },
  {
    name: "Global Art & Design Education Expo 2025",
    organization: "Zista Education",
    tags: ["event", "design"],
    issue_date: "2025-03-23",
    trust_level: "Self-declared",
  },
  {
    name: "Data Structures and Algorithms using Java",
    organization: "Infosys Springboard",
    tags: ["course", "java", "dsa"],
    issue_date: "2024-10-16",
    trust_level: "Self-declared",
  },
  {
    name: "COSHH and the Safe Use of Cleaning Chemicals",
    organization: "Knights of Safety / IACS",
    tags: ["course", "safety"],
    issue_date: "2024-05-30",
    trust_level: "Self-declared",
  },
  {
    name: "2-day Placement Preparation Programme",
    organization: "Indian Institute of Placement with Abhyuday IIT Bombay",
    tags: ["workshop", "placement"],
    issue_date: "2024-03-25",
    trust_level: "Self-declared",
  },
  {
    name: "NLP with Azure: A Dive into Speech and Language Services",
    organization: "Microsoft Learn Student Ambassadors",
    tags: ["workshop", "azure", "nlp"],
    issue_date: "2024-09-10",
    trust_level: "Self-declared",
  },
];

// Notable DSATM peer certificates from the dataset: [studentIndex, name, org, tag, issueDate, credentialId]
const peerCerts: [number, string, string, string, string, string?][] = [
  [1, "Advanced Certificate in Programming and Application Development", "IIT Madras (BS Program)", "programming", "2025-08-10", "22F3001058"],
  [1, "The Knight Life: Checkmate Margazhi 24", "IITM Paradox in Margazhi 2024", "competition", "2024-05-25", "PRDX24M0827"],
  [2, "Full Stack Web Development training", "Mindenious", "web", "2025-05-18", "MIND-TRN-25E080"],
  [2, "AI Dashboards using Microsoft Power BI", "Skill Nation", "analytics", "2024-11-10"],
  [3, "An AI Powered Adaptive VR System Enhancing Learning & Gaming", "AMISE 5.0, Dept. of Mechanical Engineering, DSATM", "publication", "2026-03-30"],
  [3, "AWS Cloud Practitioner Essentials", "AWS Training & Certification", "cloud", "2025-12-17"],
  [4, "BYTE BATTLE coding contest", "Dept. of CSE (AI), DSATM", "hackathon", "2025-10-23", "DSATM/CSE-AI/C/34"],
  [4, "Python Programming for Agentic AI", "Capabl (Agentic AI Saksham)", "ai", "2026-05-21", "CPBLtf26py1363"],
  [5, "VTU 4th Rank, CGPA 9.44", "Visvesvaraya Technological University", "academic", "2025-05-15"],
  [6, "Foundations of AI, 4-week internship", "Microsoft / Edunet Foundation with AICTE", "internship", "2025-05-10", "INTERNSHIP_1741757884"],
  [7, "NPTEL: Blockchain and its Applications (12 weeks)", "IIT Kharagpur (NPTEL / SWAYAM)", "blockchain", "2026-04-15", "NPTEL26CS34S1150203212"],
  [8, "Hackathon, TechFusion 2.0", "Dept. of CSE (IoT & Cybersecurity), DSATM", "hackathon", "2026-04-27"],
  [9, "Pitch Craft 2025", "Maker Space club, DSATM", "hackathon", "2025-05-15"],
  [10, "CodeRush, AlgoRave", "Dept. of CSE(AI), DSATM", "hackathon", "2025-04-08"],
  [11, "Full Stack Web Development in MERN", "Web Stack Academy (WSA)", "internship", "2025-11-20", "WMSI25_004"],
  [12, "NCC 'B' Certificate (A Grade)", "2 KAR BN NCC, Directorate KAR & GOA", "ncc", "2025-05-02", "KAR & GOA /B CERT/ARMY/25/0544"],
  [13, "Building an On-Premise Data Warehouse using SAP BW/4HANA", "SAP Learning", "data", "2026-04-21"],
  [14, "Aptos Hackathon — Project CryptoPredictz (2nd Prize)", "Aptos, Telegram Track", "hackathon", "2025-02-12"],
  [15, "HUNT-A-THON — Project PokeArch (2nd, NFT Explorers)", "HUNT-A-THON (Archway ecosystem)", "hackathon", "2025-03-01"],
  [16, "Next-Gen AI-Powered Personalized Learning: Survey", "MAT Journals (e-ISSN 3049-0219)", "publication", "2025-04-01"],
  [17, "8-Hour Hackathon, AlgoRave (1st Place)", "Dept. of CSE(AI), DSATM", "hackathon", "2025-04-08"],
  [18, "Prompt Warriors, AlgoRave (1st Place)", "Dept. of CSE(AI), DSATM", "hackathon", "2025-04-08"],
  [19, "AI Proctoring System Development Internship", "Hysteresis Pvt Ltd", "internship", "2025-03-06", "HYSTEPUNAZCHR756"],
];

export function seedDemo(): Store {
  const today = new Date(),
    uid = () => crypto.randomUUID(),
    date = (offset: number) =>
      new Date(
        Date.UTC(
          today.getUTCFullYear(),
          today.getUTCMonth(),
          today.getUTCDate() + offset,
        ),
      )
        .toISOString()
        .slice(0, 10),
    at = (d: number) => date(d) + "T08:00:00Z";

  const teacherList: [string, string, boolean, string][] = [
    ["G Manjula Srihari", "teacher", true, "Head of Department"],
    ["Dr. Anjana Devi S C", "hod", false, "Associate Professor"],
    ["Dr. Kavitha Rao", "member2", false, "Assistant Professor"],
    ["Prof. Rajesh Kumar", "member3", false, "Assistant Professor"],
  ];

  const users: User[] = [
    ...studentRecords.map(([name], i) => ({
      id: "demo-" + (i + 1),
      name,
      role: "student" as Role,
      email: (i === 0 ? "student" : "student" + (i + 1)) + "@certrack.demo",
      is_hod: false,
      is_active: true,
      email_verified: true,
    })),
    ...teacherList.map(([name, alias, isHod], i) => ({
      id: "demo-" + (studentRecords.length + i + 1),
      name,
      role: "teacher" as Role,
      email: alias + "@certrack.demo",
      is_hod: isHod,
      is_active: true,
      email_verified: true,
    })),
    {
      id: "demo-" + (studentRecords.length + teacherList.length + 1),
      name: "DSATM Admin",
      role: "admin" as Role,
      email: "admin@certrack.demo",
      is_hod: false,
      is_active: true,
      email_verified: true,
    },
  ];

  const profiles: Record<string, Fields> = {};
  studentRecords.forEach(([, usn, sem, branch], i) => {
    const u = users[i];
    profiles[u.id] = {
      name: u.name,
      institute: "DSATM",
      department: "CSE",
      branch,
      degree: "B.E.",
      roll_number: usn,
      phone: "+91 98450 000" + String(10 + i),
      college: "DSATM (Dayananda Sagar Academy of Technology and Management)",
      graduation_year: sem === "VIII" ? "2025" : sem === "VI" || sem === "VII" ? "2026" : "2027",
      admission_batch: sem === "VIII" ? "2021" : sem === "VII" ? "2022" : "2023",
      student_type: "Regular",
      statement_code: uid(),
    };
  });

  teacherList.forEach(([, , , designation], i) => {
    const u = users[studentRecords.length + i];
    profiles[u.id] = {
      name: u.name,
      institute: "DSATM",
      department: "CSE",
      phone: "+91 98450 1000" + i,
      designation,
      employee_id: "DSATM-CSE-0" + (i + 1),
    };
  });

  const adminUser = users[users.length - 1];
  profiles[adminUser.id] = {
    name: adminUser.name,
    institute: "DSATM",
    department: "Administration",
  };

  Object.assign(profiles[users[0].id], {
    cgpa: "9.1",
    linkedin: "https://www.linkedin.com/",
    github: "https://github.com/",
    skills: "Java, DSA, Python, Machine Learning, LangChain, AWS Bedrock, OCI AI, Azure NLP",
    bio: "6th Semester B.E. CSE student at DSATM (USN: 1DT23CG030) with 13 documented achievements across AI/ML internships, Oracle Cloud certifications, and national hackathons.",
    city: "Bengaluru",
    state: "Karnataka",
    gender: "Woman",
    date_of_birth: "2005-05-14",
    address: "Kanakapura Road, Udayapura, Bengaluru",
    username: "neha-1dt23cg030",
    visible: "true",
  });

  const primaryTeacher = users[studentRecords.length];
  const secondaryTeacher = users[studentRecords.length + 1];

  const certificates: Owned[] = [
    ...nehaCerts.map((c, i) => ({
      id: uid(),
      user_id: users[0].id,
      name: c.name,
      organization: c.organization,
      tags: c.tags,
      issue_date: c.issue_date,
      expiry_date: i === 0 ? date(20) : i === 1 ? date(-10) : "",
      credential_id: c.credential_id,
      verify_code: uid(),
      is_public: i % 2 === 0,
      trust_level: c.trust_level,
      verifier: c.trust_level === "Faculty-verified" ? primaryTeacher.name : c.trust_level === "Issuer-verified" ? c.organization : undefined,
      verified_at: c.trust_level !== "Self-declared" ? at(-i * 3) : undefined,
      file_hash: i === 6 ? "a3f9c2d1e04b7890" : undefined,
      created_at: at(-i * 3),
    })),
    ...peerCerts.map(([studentIdx, name, organization, tag, issue_date, credential_id], i) => ({
      id: uid(),
      user_id: users[studentIdx].id,
      name,
      organization,
      tags: [tag, "DSATM"],
      issue_date,
      expiry_date: "",
      credential_id,
      verify_code: uid(),
      is_public: true,
      trust_level: (i % 2 === 0 ? "Faculty-verified" : "Self-declared") as "Faculty-verified" | "Self-declared",
      verifier: i % 2 === 0 ? primaryTeacher.name : undefined,
      verified_at: i % 2 === 0 ? at(-10 - i) : undefined,
      created_at: at(-15 - i),
    })),
  ];

  // Rules Engine (DSATM AICTE Regular 100 pts)
  const ruleSetId = "11111111-1111-4111-8111-111111111101";
  const rule_sets: DemoRuleSet[] = [
    {
      id: ruleSetId,
      institution: "DSATM",
      name: "Sample rules: confirm with your college",
      admission_batch: "All",
      student_type: "Regular",
      total_required: 100,
      group_minimums: {
        "Technical & Innovation": 30,
        "Community & NSS": 20,
        "Cultural, Sports & Leadership": 15,
      },
      is_active: true,
    },
  ];
  const rule_categories: DemoRuleCategory[] = [
    {
      id: "cat-hackathons",
      rule_set_id: ruleSetId,
      group_name: "Technical & Innovation",
      name: "Hackathons & Coding Contests",
      points_by_level: { College: 8, State: 12, National: 15, International: 20 },
      cap: 30,
      min_hours: 6,
      required_evidence: "Event certificate or result proof",
    },
    {
      id: "cat-internships",
      rule_set_id: ruleSetId,
      group_name: "Technical & Innovation",
      name: "Internships & Industry Training",
      points_by_level: { "2-Week": 10, "4-Week": 20, "8+ Week": 20 },
      cap: 30,
      min_hours: 40,
      required_evidence: "Internship completion letter",
    },
    {
      id: "cat-courses",
      rule_set_id: ruleSetId,
      group_name: "Technical & Innovation",
      name: "Courses, Certifications & Workshops",
      points_by_level: { Workshop: 7, Certification: 15, "NPTEL / Global": 20 },
      cap: 30,
      min_hours: 4,
      required_evidence: "Issued certificate with credential ID",
    },
    {
      id: "cat-research",
      rule_set_id: ruleSetId,
      group_name: "Technical & Innovation",
      name: "Research Publications & Patents",
      points_by_level: { Conference: 15, Journal: 20, Patent: 20 },
      cap: 25,
      min_hours: 10,
      required_evidence: "Published paper / acceptance certificate",
    },
    {
      id: "cat-nss",
      rule_set_id: ruleSetId,
      group_name: "Community & NSS",
      name: "NSS / Community Outreach & Volunteering",
      points_by_level: { Campus: 8, Local: 12, "State / Camp": 20 },
      cap: 30,
      min_hours: 15,
      required_evidence: "Attendance log & geo-tagged photo",
    },
    {
      id: "cat-sports",
      rule_set_id: ruleSetId,
      group_name: "Cultural, Sports & Leadership",
      name: "Sports, NCC & Cultural Events",
      points_by_level: { College: 5, "University / State": 10, National: 15 },
      cap: 20,
      min_hours: 4,
      required_evidence: "Official event or NCC certificate",
    },
    {
      id: "cat-leadership",
      rule_set_id: ruleSetId,
      group_name: "Cultural, Sports & Leadership",
      name: "Entrepreneurship, Clubs & Leadership",
      points_by_level: { Member: 5, "Lead / Organizer": 10, "Startup / Fest": 15 },
      cap: 20,
      min_hours: 8,
      required_evidence: "Faculty coordinator sign-off",
    },
  ];

  const requestSeeds: {
    owner: number;
    event_name: string;
    type: string;
    status: string;
    startOffset: number;
    endOffset: number;
    notes: string;
    flags?: string[];
  }[] = [
    {
      owner: 0,
      event_name: "3-day AI Workshop: Resume Screening Tool with LangChain and AWS Bedrock",
      type: "Workshop",
      status: "approved",
      startOffset: -10,
      endOffset: -8,
      notes: "Innomatics Research Labs hands-on AI workshop (USN: 1DT23CG030).",
    },
    {
      owner: 0,
      event_name: "Global Art & Design Education Expo 2025",
      type: "Other",
      status: "approved",
      startOffset: -5,
      endOffset: -5,
      notes: "Representing DSATM at Zista Education Expo.",
    },
    {
      owner: 0,
      event_name: "Adobe India Hackathon, Round 1 (MCQ + Coding)",
      type: "Hackathon",
      status: "pending",
      startOffset: 3,
      endOffset: 4,
      notes: "Team Pseudocoders · Representing DSATM CSE.",
    },
    {
      owner: 0,
      event_name: "IP Utsav Masterclass Series (AICTE & MoE)",
      type: "Workshop",
      status: "rejected",
      startOffset: 6,
      endOffset: 7,
      notes: "Online AICTE Innovation Cell masterclass.",
    },
    {
      owner: 0,
      event_name: "Tata Imagination Challenge 2025",
      type: "Competition",
      status: "withdrawn",
      startOffset: 10,
      endOffset: 10,
      notes: "Withdrawn due to internal test schedule.",
    },
    {
      owner: 3,
      event_name: "HackVerse, TechFusion 2025",
      type: "Hackathon",
      status: "pending",
      startOffset: 2,
      endOffset: 4,
      notes: "Team Binary Brawn · Dept. of CSE (IoT & Cybersecurity), DSATM.",
    },
    {
      owner: 4,
      event_name: "ArtPark CodeForge Hackathon",
      type: "Hackathon",
      status: "pending",
      startOffset: 0,
      endOffset: 1,
      notes: "Team Vyan · IISc Bangalore prototype round.",
      flags: ["Overlaps another request"],
    },
    {
      owner: 8,
      event_name: "Ideathon & Hackathon, TechFusion 2.0",
      type: "Hackathon",
      status: "pending",
      startOffset: 5,
      endOffset: 7,
      notes: "Team Ideon / Team Codex · DSATM.",
    },
    {
      owner: 20,
      event_name: "Ventus AI Paper Presentation (ICWCIE-2026)",
      type: "Conference",
      status: "approved",
      startOffset: -1,
      endOffset: 0,
      notes: "Real-Time Air Quality Index Prediction paper presentation.",
    },
    {
      owner: 3,
      event_name: "AMISE 5.0 Paper Presentation",
      type: "Conference",
      status: "approved",
      startOffset: 0,
      endOffset: 0,
      notes: "AI Powered Adaptive VR System · Dept. of Mechanical Engineering, DSATM.",
    },
    {
      owner: 10,
      event_name: "CodeRush, AlgoRave",
      type: "Hackathon",
      status: "approved",
      startOffset: -3,
      endOffset: -2,
      notes: "Dept. of CSE(AI), DSATM.",
    },
    {
      owner: 12,
      event_name: "NCC Army Attachment Camp, Belgaum",
      type: "Leave",
      status: "approved",
      startOffset: -6,
      endOffset: -4,
      notes: "2 KAR BN NCC, Directorate KAR & GOA.",
    },
    {
      owner: 1,
      event_name: "IITM Paradox — Python Coding & DSA Triathlon",
      type: "Competition",
      status: "rejected",
      startOffset: 8,
      endOffset: 9,
      notes: "IIT Madras BS Program technical fest.",
    },
  ];

  const requests: Owned[] = requestSeeds.map((r, i) => {
    const decided = ["approved", "rejected"].includes(r.status);
    const approver = i % 2 === 0 ? primaryTeacher.name : secondaryTeacher.name;
    return {
      id: uid(),
      user_id: users[r.owner].id,
      event_name: r.event_name,
      type: r.type,
      status: r.status,
      start_date: date(r.startOffset),
      end_date: date(r.endOffset),
      created_at: at(i < 5 ? 0 : -i),
      decided_at: decided ? at(i < 5 ? 0 : -i + 1) : undefined,
      approver: decided ? approver : undefined,
      remark:
        r.status === "rejected"
          ? "Please attach the official DSATM department invitation before resubmitting."
          : r.status === "approved"
            ? "Approved by " + approver + "."
            : "",
      ...(r.status === "pending"
        ? {
            file_url: "/demo-files/sample",
            file_name: "DSATM_Event_Proof.svg",
            file_type: "image/svg+xml",
          }
        : {}),
      flags: r.flags || [],
      notes: r.notes,
      mail_sent: r.status === "approved" && i % 2 === 0,
    };
  });

  // Neha Mruthunjaya Manashetty starts at 62 / 100 verified points (per MVP demo story!)
  // 20 (Internship) + 15 (OCI AI) + 15 (YUVA AI) + 12 (Adobe Hackathon) = 62 pts verified!
  const claims: DemoClaim[] = [
    {
      id: "claim-neha-1",
      user_id: users[0].id,
      rule_set_id: ruleSetId,
      category_id: "cat-internships",
      title: "Machine Learning, 1-month internship",
      organization: "SkillCraft Technology",
      level: "4-Week",
      start_date: "2026-02-15",
      end_date: "2026-03-17",
      hours: 120,
      certificate_id: certificates[0].id,
      status: "approved",
      trust_level: "Faculty-verified",
      points_claimed: 20,
      points_awarded: 20,
      verified_by: primaryTeacher.id,
      verifier: primaryTeacher.name,
      verified_at: at(-12),
      verify_code: uid(),
      created_at: at(-14),
    },
    {
      id: "claim-neha-2",
      user_id: users[0].id,
      rule_set_id: ruleSetId,
      category_id: "cat-courses",
      title: "Oracle Cloud Infrastructure 2025 Certified AI Foundations Associate",
      organization: "Oracle University",
      level: "Certification",
      start_date: "2026-02-14",
      end_date: "2026-02-14",
      hours: 16,
      certificate_id: certificates[4].id,
      status: "approved",
      trust_level: "Faculty-verified",
      points_claimed: 15,
      points_awarded: 15,
      verified_by: primaryTeacher.id,
      verifier: primaryTeacher.name,
      verified_at: at(-20),
      verify_code: uid(),
      created_at: at(-21),
    },
    {
      id: "claim-neha-3",
      user_id: users[0].id,
      rule_set_id: ruleSetId,
      category_id: "cat-courses",
      title: "YUVA AI for ALL",
      organization: "IndiaAI and Intellipaat",
      level: "Certification",
      start_date: "2026-04-12",
      end_date: "2026-04-12",
      hours: 12,
      certificate_id: certificates[2].id,
      status: "approved",
      trust_level: "Faculty-verified",
      points_claimed: 15,
      points_awarded: 15,
      verified_by: primaryTeacher.id,
      verifier: primaryTeacher.name,
      verified_at: at(-8),
      verify_code: uid(),
      created_at: at(-9),
    },
    {
      id: "claim-neha-4",
      user_id: users[0].id,
      rule_set_id: ruleSetId,
      category_id: "cat-hackathons",
      title: "Adobe India Hackathon, Round 1 (MCQ + Coding)",
      organization: "Adobe (via Unstop)",
      level: "State",
      start_date: "2025-09-20",
      end_date: "2025-09-20",
      hours: 8,
      certificate_id: certificates[6].id,
      file_hash: "a3f9c2d1e04b7890",
      status: "approved",
      trust_level: "Faculty-verified",
      points_claimed: 12,
      points_awarded: 12,
      verified_by: primaryTeacher.id,
      verifier: primaryTeacher.name,
      verified_at: at(-5),
      verify_code: uid(),
      created_at: at(-6),
    },
    {
      id: "claim-neha-5",
      user_id: users[0].id,
      rule_set_id: ruleSetId,
      category_id: "cat-hackathons",
      title: "Tata Quiz, Tata Imagination Challenge 2025",
      organization: "Tata Group (via Unstop)",
      level: "National",
      start_date: date(2),
      end_date: date(2),
      hours: 6,
      certificate_id: certificates[5].id,
      file_url: "/demo-files/sample",
      file_name: "DSATM_Event_Proof.svg",
      file_type: "image/svg+xml",
      status: "pending",
      trust_level: "Self-declared",
      points_claimed: 15,
      points_awarded: 0,
      flags: [],
      verify_code: uid(),
      created_at: at(-1),
    },
    {
      id: "claim-neha-6",
      user_id: users[0].id,
      rule_set_id: ruleSetId,
      category_id: "cat-courses",
      title: "3-day AI Workshop: Resume Screening Tool with LangChain and AWS Bedrock",
      organization: "Innomatics Research Labs",
      level: "Workshop",
      start_date: "2026-04-16",
      end_date: "2026-04-18",
      hours: 18,
      certificate_id: certificates[1].id,
      file_url: "/demo-files/sample",
      file_name: "DSATM_Event_Proof.svg",
      file_type: "image/svg+xml",
      status: "pending",
      trust_level: "Self-declared",
      points_claimed: 7,
      points_awarded: 0,
      flags: ["Category cap already reached"],
      is_backfill: true,
      verify_code: uid(),
      created_at: at(0),
    },
    // Peer pending claims for G Manjula Srihari's Mentor Review Queue
    {
      id: "claim-peer-1",
      user_id: users[3].id,
      rule_set_id: ruleSetId,
      category_id: "cat-hackathons",
      title: "HackVerse, TechFusion 2025",
      organization: "Dept. of CSE (IoT & Cybersecurity), DSATM",
      level: "National",
      start_date: date(2),
      end_date: date(4),
      hours: 24,
      leave_request_id: requests[5].id,
      file_url: "/demo-files/sample",
      file_name: "DSATM_Event_Proof.svg",
      file_type: "image/svg+xml",
      status: "pending",
      trust_level: "Self-declared",
      points_claimed: 15,
      points_awarded: 0,
      flags: [],
      verify_code: uid(),
      created_at: at(-1),
    },
    {
      id: "claim-peer-2",
      user_id: users[4].id,
      rule_set_id: ruleSetId,
      category_id: "cat-hackathons",
      title: "ArtPark CodeForge Hackathon",
      organization: "IISc Bangalore (via Unstop)",
      level: "State",
      start_date: date(0),
      end_date: date(1),
      hours: 4,
      leave_request_id: requests[6].id,
      file_url: "/demo-files/sample",
      file_name: "DSATM_Event_Proof.svg",
      file_type: "image/svg+xml",
      file_hash: "a3f9c2d1e04b7890",
      status: "pending",
      trust_level: "Self-declared",
      points_claimed: 12,
      points_awarded: 0,
      flags: ["Duplicate file hash detected", "Below 6h minimum (4h logged)"],
      verify_code: uid(),
      created_at: at(0),
    },
  ];

  const points_ledger: DemoLedgerEntry[] = claims
    .filter((c) => c.status === "approved")
    .map((c) => ({
      id: uid(),
      user_id: c.user_id,
      claim_id: c.id,
      category_id: c.category_id,
      points_delta: c.points_awarded,
      reason: "Approved: " + c.title,
      verifier_name: c.verifier || primaryTeacher.name,
      created_at: c.verified_at || c.created_at,
    }));

  const feed = courses.map(([title, source, topic, link], i) => ({
    id: uid(),
    title,
    source,
    topic,
    link,
    type: i < 8 ? "Course" : "Contest",
    deadline: i < 8 ? "" : date(6 + (i - 8) * 3),
  }));

  const activity: Store["events"] = [];
  for (let d = 29; d >= 0; d--)
    for (const [j, kind] of [
      "signup",
      "login",
      "request_created",
      "certificate_added",
    ].entries())
      for (let n = 0; n < 1 + ((d * 3 + j) % 5); n++)
        activity.push({
          kind,
          user_id: users[(d + n + j) % users.length].id,
          at: at(-d),
        });
  for (let months = 1; months <= 5; months++) {
    const month = new Date(
      Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - months, 1),
    ).toISOString();
    for (let n = 0; n < 12 - months; n++)
      activity.push({ kind: "signup", user_id: users[n].id, at: month });
  }

  const notices = [
    "Machine Learning, 1-month internship expires in 20 days",
    "YUVA AI for ALL verified (+15 pts) by G Manjula Srihari",
    "Global Art & Design Education Expo 2025 approved",
    "IP Utsav Masterclass Series needs an updated invitation",
  ].map((title, i) => ({
    id: uid(),
    title,
    body:
      i === 0
        ? "Review your credential details."
        : "View the decision in your DSATM Activity Passport.",
    user_id: users[0].id,
    link: i === 0 ? "/student/certificates" : "/student/passport",
    created_at: at(-i),
    read_at: i ? "read" : "",
  }));

  return {
    users,
    profiles,
    certificates,
    requests,
    notices,
    events: activity,
    feed,
    rule_sets,
    rule_categories,
    claims,
    points_ledger,
    institutes: instituteNames.map((name) => ({
      id: uid(),
      name,
      day_limit: 10,
    })),
    deleted: [
      {
        kind: "certificate",
        row: {
          id: uid(),
          name: "DSATM Orientation Participation Badge",
          user_id: users[2].id,
        },
      },
    ],
  };
}
