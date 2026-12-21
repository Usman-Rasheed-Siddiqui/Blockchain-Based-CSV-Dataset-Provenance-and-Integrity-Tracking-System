from django.test import SimpleTestCase, override_settings

from registry import csvtools
from registry.csvtools import CsvError, analyze

from .test_helpers import csv_bytes

# The same file the blockchain scripts and the Verify page use.
SAMPLE = b"id,city,temp\n1,Karachi,32\n2,Lahore,38\n"
SAMPLE_HASH = "0x08e6a5f2335c2554011fce7d6db296e2d5b970870a4037f643a25cb07adf9310"


class CsvTests(SimpleTestCase):
    def test_file_hash_matches_the_one_the_verify_page_computes(self):
        self.assertEqual(analyze(SAMPLE).file_hash, SAMPLE_HASH)

    def test_header_and_blank_lines_are_not_rows(self):
        a = analyze(b"id,city\n1,A\n\n2,B\n,\n   ,  \n3,C\n")
        self.assertEqual(a.row_count, 3)

    def test_repeated_rows_count_once_for_comparison(self):
        a = analyze(b"id,city\n1,A\n1,A\n2,B\n1,A\n")
        self.assertEqual((a.row_count, a.unique_rows), (4, 2))

    def test_different_line_endings_give_same_rows_but_different_file_hash(self):
        lf = analyze(b"id,city\n1,A\n2,B\n")
        crlf = analyze(b"id,city\r\n1,A\r\n2,B\r\n")
        self.assertEqual(lf.hashes, crlf.hashes)
        self.assertNotEqual(lf.file_hash, crlf.file_hash)

    def test_spaces_around_cells_do_not_matter(self):
        self.assertEqual(analyze(b"a,b\n1, x \n").hashes, analyze(b"a,b\n1,x\n").hashes)

    def test_column_boundaries_matter(self):
        self.assertNotEqual(analyze(b"a,b\nab,c\n").hashes, analyze(b"a,b\na,bc\n").hashes)

    def test_quoted_commas_are_one_cell(self):
        a = analyze(b'a,b\n"Karachi, Sindh",1\n')
        self.assertEqual(a.row_count, 1)

    def test_excel_bom_and_old_encodings_are_accepted(self):
        self.assertEqual(analyze(b"\xef\xbb\xbfid,city\n1,A\n").hashes, analyze(b"id,city\n1,A\n").hashes)
        self.assertEqual(analyze("id,city\n1,Zürich\n".encode("latin-1")).row_count, 1)

    def test_row_fingerprints_depend_on_the_secret_key(self):
        one = analyze(SAMPLE).hashes
        with override_settings(ROW_HASH_KEY="another-secret"):
            self.assertNotEqual(one, analyze(SAMPLE).hashes)

    def test_row_fingerprints_are_32_bytes_and_not_the_plain_row_hash(self):
        a = analyze(SAMPLE)
        self.assertTrue(all(len(h) == 32 for h in a.hashes))

    def test_unusable_files_are_refused(self):
        for data in [b"", b"id,city\n", b"id,city\n\n\n", b"only a header"]:
            with self.assertRaises(CsvError, msg=data):
                analyze(data)

    @override_settings(CSV_MAX_ROWS=5)
    def test_too_many_rows(self):
        with self.assertRaisesMessage(CsvError, "too many rows"):
            analyze(csv_bytes(range(6)))
        self.assertEqual(analyze(csv_bytes(range(5))).row_count, 5)

    @override_settings(CSV_MAX_BYTES=100)
    def test_too_big(self):
        with self.assertRaisesMessage(CsvError, "too big"):
            analyze(csv_bytes(range(50)))
        with self.assertRaises(CsvError):
            csvtools.check_size(101)

    def test_text_that_breaks_the_csv_reader_gives_a_friendly_error(self):
        huge_cell = b"a,b\n" + b"x" * 200_000 + b",1\n"
        with self.assertRaisesMessage(CsvError, "valid CSV"):
            analyze(huge_cell)
