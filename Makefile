.PHONY: demo test python-test lint build clean

demo:
	npm run dev

test:
	npx tsx --test tests/*.test.ts
	PYTHONPATH=python python3 -m unittest discover -s python/tests -p "test_*.py" -v

python-test:
	PYTHONPATH=python python3 -m unittest discover -s python/tests -p "test_*.py" -v

lint:
	npm run lint

build:
	npm run build

clean:
	rm -rf dist
