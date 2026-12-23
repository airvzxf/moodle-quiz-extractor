<?php
// Seeds the Moodle lab (issue #12). It runs inside the container:
// `tools/moodle-lab/lab.sh seed`, which passes it the language: es or en.
//
// Creates (or recreates) the course MQX-LAB with quizzes that cover the cases
// of the extension, a student and their attempts. It uses the test data
// generators of Moodle itself. All the content is made up, and all of it is in
// that language; the keys, the short name of the course and the user do not change.
//
// Prints to standard output a JSON with the cmids and attempt ids that
// capture.mjs uses, and the language of the interface.

$lablang = $argv[1] ?? '';
if (!in_array($lablang, ['es', 'en'], true)) {
    fwrite(STDERR, "Usage: seed.php <es|en>\n");
    exit(1);
}

define('CLI_SCRIPT', true);
require('/var/www/html/config.php');
require_once($CFG->libdir . '/testing/generator/lib.php');
require_once($CFG->dirroot . '/mod/quiz/locallib.php');
require_once($CFG->dirroot . '/course/lib.php');
require_once($CFG->dirroot . '/question/format/xml/format.php');

use mod_quiz\quiz_attempt;
use mod_quiz\quiz_settings;

const COURSE_SHORTNAME = 'MQX-LAB';
const STUDENT_USERNAME = 'estudiante1';
const STUDENT_PASSWORD = 'Estudiante-lab-1';

\core\session\manager::set_user(get_admin());
$gen = new testing_data_generator();
$quizgen = $gen->get_plugin_generator('mod_quiz');

/** The text in the language of the lab. */
function lab_text(string $es, string $en): string {
    global $lablang;
    return $lablang === 'en' ? $en : $es;
}

// Interface language: in Spanish, es_mx as in the UnADM. Without its pack Moodle
// would show English and say nothing.
$lang = lab_text('es_mx', 'en');
if ($lang !== 'en' && !file_exists($CFG->dataroot . "/lang/$lang/langconfig.php")) {
    fwrite(STDERR, "The language pack $lang is missing: run tools/moodle-lab/lab.sh up\n");
    exit(1);
}
set_config('lang', $lang);

// --- Course and student -----------------------------------------------------

if ($old = $DB->get_record('course', ['shortname' => COURSE_SHORTNAME])) {
    delete_course($old, false);
}
$course = $gen->create_course([
    'fullname' => lab_text('Laboratorio MQX – Cuestionarios de prueba', 'MQX Lab – Test quizzes'),
    'shortname' => COURSE_SHORTNAME,
    'numsections' => 2,
]);
course_update_section($course, $DB->get_record('course_sections', ['course' => $course->id, 'section' => 1]),
    ['name' => lab_text('Unidad 1', 'Unit 1')]);
course_update_section($course, $DB->get_record('course_sections', ['course' => $course->id, 'section' => 2]),
    ['name' => lab_text('Unidad 2', 'Unit 2')]);

$profile = [
    'firstname' => lab_text('Estudiante', 'Lab'),
    'lastname' => lab_text('Laboratorio', 'Student'),
    'lang' => $lang,
];
$student = $DB->get_record('user', ['username' => STUDENT_USERNAME]);
if (!$student) {
    $student = $gen->create_user([
        'username' => STUDENT_USERNAME,
        'password' => STUDENT_PASSWORD,
        'email' => 'estudiante1@example.invalid',
    ] + $profile);
} else {
    // The record is read again: the attempts are created in the language that it says.
    $DB->update_record('user', (object)(['id' => $student->id] + $profile));
    $student = $DB->get_record('user', ['id' => $student->id]);
}
$gen->enrol_user($student->id, $course->id, 'student');

// --- Questions: versioned Moodle XML (questions.xml) -------------------------

/** Small, deterministic PNG: a background color with a white stripe. */
function lab_png(int $r, int $g, int $b, int $w, int $h): string {
    $img = imagecreatetruecolor($w, $h);
    imagefill($img, 0, 0, imagecolorallocate($img, $r, $g, $b));
    imagefilledrectangle($img, 0, intdiv($h, 3), $w - 1, intdiv(2 * $h, 3), imagecolorallocate($img, 255, 255, 255));
    ob_start();
    imagepng($img, null, 9);
    return ob_get_clean();
}

$coursecontext = context_course::instance($course->id);
$bank = \core_question\local\bank\question_bank_helper::get_default_open_instance_system_type($course, true);
$bankcontext = context_module::instance($bank->id);
$category = question_get_default_category($bankcontext->id, true);

$xml = preg_replace_callback('/\{\{png:(\d+),(\d+),(\d+),(\d+),(\d+)\}\}/',
    fn($m) => base64_encode(lab_png((int)$m[1], (int)$m[2], (int)$m[3], (int)$m[4], (int)$m[5])),
    file_get_contents(__DIR__ . '/questions.xml'));
// {{t:Spanish||English}}. The texts may have [[1]] and {1:MULTICHOICE:…}, of Moodle.
$xml = preg_replace_callback('/\{\{t:(.*?)\}\}/s', function ($m) {
    $texts = explode('||', $m[1]);
    return count($texts) === 2 ? lab_text(...$texts) : $m[0];
}, $xml);
// A marker with a typo is still there. The comments do not count: one explains the markers.
if (preg_match('/.*(?:\{\{|\|\||\}\}).*/', preg_replace('/<!--.*?-->/s', '', $xml), $m)) {
    fwrite(STDERR, "questions.xml has a marker that could not be resolved:\n" . trim($m[0]) . "\n");
    exit(1);
}
$xmlfile = make_request_directory() . '/questions.xml';
file_put_contents($xmlfile, $xml);

$format = new qformat_xml();
$format->setCategory($category);
$format->setContexts([$bankcontext]);
$format->setCourse($course);
$format->setFilename($xmlfile);
$format->setRealfilename('questions.xml');
$format->setMatchgrades('error');
$format->setCatfromfile(false);
$format->setContextfromfile(false);
$format->setStoponerror(true);
$format->set_display_progress(false);
ob_start();
$ok = $format->importpreprocess() && $format->importprocess() && $format->importpostprocess();
$importlog = ob_get_clean();
if (!$ok) {
    fwrite(STDERR, strip_tags($importlog) . "\n");
    throw new moodle_exception('The import of questions.xml failed.');
}

$q = [];
$sql = "SELECT q.id, q.name
          FROM {question} q
          JOIN {question_versions} qv ON qv.questionid = q.id
          JOIN {question_bank_entries} qbe ON qbe.id = qv.questionbankentryid
         WHERE qbe.questioncategoryid = :cat AND q.parent = 0";
foreach ($DB->get_records_sql($sql, ['cat' => $category->id]) as $row) {
    $q[$row->name] = $row;
}

function lab_quiz(string $name, int $section, array $settings, array $pages): stdClass {
    global $gen, $course;
    $quiz = $gen->create_module('quiz', array_merge([
        'course' => $course->id,
        'section' => $section,
        'name' => $name,
        'shuffleanswers' => 0,
        'preferredbehaviour' => 'deferredfeedback',
    ], $settings));
    foreach ($pages as $i => $questions) {
        foreach ($questions as $q) {
            quiz_add_quiz_question($q->id, $quiz, $i + 1);
        }
    }
    quiz_settings::create($quiz->id)->get_grade_calculator()->recompute_quiz_sumgrades();
    return $quiz;
}

/** Attempt of the student; `$responses` by slot, `$finish` submits it. */
function lab_attempt(stdClass $quiz, array $responses = [], bool $finish = false): int {
    global $quizgen, $student;
    \core\session\manager::set_user($student);
    $attempt = $quizgen->create_attempt($quiz->id, $student->id);
    // Like mod_quiz_generator::submit_responses, but with the public API
    // (that one uses get_question_usage(), reserved for PHPUnit).
    $attemptobj = quiz_attempt::create($attempt->id);
    $postdata = [];
    foreach ($responses as $slot => $summary) {
        $qa = $attemptobj->get_question_attempt($slot);
        $postdata[$qa->get_control_field_name('sequencecheck')] = (string)$qa->get_sequence_check_count();
        $postdata[$qa->get_flag_field_name()] = (string)(int)$qa->is_flagged();
        // Visible text (e.g. 'Linux') or, if it depends on the language, the
        // response variables as they are (e.g. ['answer' => '0']).
        $response = is_array($summary) ? $summary : $qa->get_question()->un_summarise_response($summary);
        foreach ($response as $name => $value) {
            $postdata[$qa->get_qt_field_name($name)] = (string)$value;
        }
    }
    if ($postdata) {
        $attemptobj->process_submitted_actions(time(), false, $postdata);
    }
    if ($finish) {
        $attemptobj->process_submit(time(), false);
        $attemptobj->process_grade_submission(time());
    }
    \core\session\manager::set_user(get_admin());
    return (int)$attempt->id;
}

// --- Quizzes -------------------------------------------------------------------

$free = ['navmethod' => QUIZ_NAVMETHOD_FREE];
$seq = ['navmethod' => QUIZ_NAVMETHOD_SEQ];

$quizzes = [];
$quizzes['una-pagina'] = lab_quiz(lab_text('Una página', 'One page'), 1, $free, [[$q['so'], $q['kernel'], $q['ram'], $q['bin']]]);
$quizzes['libre'] = lab_quiz(lab_text('Varias páginas (navegación libre)', 'Several pages (free navigation)'), 1, $free, [
    [$q['so'], $q['transporte']], [$q['kernel'], $q['diagrama']], [$q['primos'], $q['capital']],
]);
$quizzes['secuencial'] = lab_quiz(lab_text('Varias páginas (navegación secuencial)', 'Several pages (sequential navigation)'), 1, $seq, [
    [$q['ram'], $q['bin']], [$q['tierra'], $q['capital']],
]);
$quizzes['imagenes'] = lab_quiz(lab_text('Imágenes en enunciado y opciones', 'Images in the question and the options'), 2, $free,
    [[$q['diagrama'], $q['colores']]]);
$quizzes['no-soportadas'] = lab_quiz(lab_text('Tipos no soportados', 'Unsupported types'), 2, $free, [[
    $q['so'], $q['emparejamiento'], $q['respuesta-corta'], $q['numerica'], $q['ensayo'], $q['huecos'], $q['cloze'],
]]);
$quizzes['revision'] = lab_quiz(lab_text('Revisión completa', 'Full review'), 2, $free, [
    [$q['so'], $q['transporte'], $q['kernel']], [$q['bin'], $q['primos'], $q['capital']],
]);
// Review without correct answer or feedback after the attempt is closed.
$limited = $free;
foreach (['immediately', 'open', 'closed'] as $when) {
    $limited["rightanswer$when"] = 0;
    $limited["specificfeedback$when"] = 0;
    $limited["generalfeedback$when"] = 0;
}
$quizzes['revision-limitada'] = lab_quiz(lab_text('Revisión limitada', 'Limited review'), 2, $limited,
    [[$q['so'], $q['ram'], $q['capital']]]);

// --- Attempts --------------------------------------------------------------------

$attempts = [];
// In progress, with a saved answer to see "Respuesta guardada" ("Answer saved").
$attempts['una-pagina'] = lab_attempt($quizzes['una-pagina'], [1 => 'Linux']);
$attempts['libre'] = lab_attempt($quizzes['libre']);
$attempts['secuencial'] = lab_attempt($quizzes['secuencial']);
$attempts['imagenes'] = lab_attempt($quizzes['imagenes']);
$attempts['no-soportadas'] = lab_attempt($quizzes['no-soportadas']);
// Finished: right, wrong, partially right and one not answered.
$attempts['revision'] = lab_attempt($quizzes['revision'], [
    1 => 'Linux',            // correct
    2 => 'TCP',              // multiple, partial (UDP is missing)
    3 => ['answer' => '0'],  // incorrect: "Falso" or "False" (true/false)
    4 => '12',               // incorrect
    // 5 not answered
    6 => lab_text('Ciudad de México', 'Mexico City'), // correct
], true);
$attempts['revision-limitada'] = lab_attempt($quizzes['revision-limitada'],
    [1 => 'HTTP', 2 => lab_text('Volátil', 'Volatile')], true);

$out = ['wwwroot' => $CFG->wwwroot, 'courseid' => (int)$course->id, 'lang' => $lang, 'quizzes' => []];
foreach ($quizzes as $key => $quiz) {
    $out['quizzes'][$key] = ['cmid' => (int)$quiz->cmid, 'attempt' => $attempts[$key] ?? null];
}
echo json_encode($out, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE), "\n";
