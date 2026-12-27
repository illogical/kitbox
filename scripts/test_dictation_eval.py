import unittest

from dictation_eval import errors, score, words


class DictationEval(unittest.TestCase):
    def test_split_names_count_as_names(self):
        self.assertEqual(words('Save it to Agent Vault, then Memory API.'), ['save', 'it', 'to', 'agentvault', 'then', 'memoryapi'])

    def test_errors_count_changes_additions_and_omissions(self):
        self.assertEqual(errors('a b c d'.split(), 'a x c d e'.split()), 2)
        self.assertEqual(errors('a b'.split(), []), 2)

    def test_wrong_names_and_missing_passages_show(self):
        result = score('Put the Plaud notes in AgentVault before we stop for the day', 'Put the plod notes in agent vault')
        self.assertEqual((result['names_said'], result['names_right']), (2, 1))
        self.assertEqual(result['longest_gap'], 6)

    def test_punctuation_and_case_are_free(self):
        self.assertEqual(score("It\u2019s done. Hermes!", "it's done hermes")['errors'], 0)


if __name__ == '__main__':
    unittest.main()
