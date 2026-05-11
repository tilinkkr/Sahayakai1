import requests
import time
import json
import urllib.parse

BASE_URL = "http://127.0.0.1:8000"

ENDPOINTS_TO_TEST = [
    {"method": "GET", "url": "/health", "desc": "Health Check API"},
    {"method": "GET", "url": "/api/v1/textbooks/", "desc": "List Textbooks"},
    {"method": "GET", "url": "/api/v1/textbooks/1", "desc": "Get Textbook ID 1"},
    {"method": "GET", "url": "/api/v1/chapters/textbook/1", "desc": "List Chapters for Textbook 1"},
    {"method": "GET", "url": "/api/v1/ui/translations?lang=en", "desc": "Get UI Translations"},
    # We will test an AI generation endpoint to verify the new Groq API key is active.
    # Note: We need a valid chapter_id. From previous runs, chapter_id=1 might exist.
    {"method": "POST", "url": "/api/v1/chapters/1/generate-summary", "desc": "Generate Chapter Summary (Tests API Key)"},
    {"method": "POST", "url": "/api/v1/chapters/1/generate-quiz", "desc": "Generate Chapter Quiz (Tests API Key)"}
]

def print_header(title):
    print(f"\n{'='*60}")
    print(f" {title} ")
    print(f"{'='*60}")

def run_tests():
    print_header("API ENDPOINTS TEST REPORT")
    total = len(ENDPOINTS_TO_TEST)
    passed = 0

    # Wait a bit for the server to spin up just in case
    time.sleep(2)

    for i, test in enumerate(ENDPOINTS_TO_TEST, 1):
        method = test["method"]
        url = f"{BASE_URL}{test['url']}"
        desc = test["desc"]

        print(f"\n[{i}/{total}] {desc}")
        print(f"Request: {method} {url}")
        
        start_time = time.time()
        try:
            if method == "GET":
                response = requests.get(url, timeout=30)
            elif method == "POST":
                response = requests.post(url, timeout=60)
            
            elapsed = (time.time() - start_time) * 1000
            status = response.status_code
            
            if status in [200, 201, 202]:
                print(f"Status: \03++[32m{status} OK\03++[0m ({elapsed:.0f}ms)")
                passed += 1
                try:
                    data = response.json()
                    # Print snippet of data
                    data_str = json.dumps(data)
                    print(f"Response Snippet: {data_str[:150]}...")
                except:
                    print("Response: <Non-JSON content>")
            else:
                print(f"Status: \03++[31m{status} FAILED\03++[0m ({elapsed:.0f}ms)")
                print(f"Error Body: {response.text}")
        except Exception as e:
            elapsed = (time.time() - start_time) * 1000
            print(f"Status: \03++[31mERROR\03++[0m ({elapsed:.0f}ms)")
            print(f"Exception: {str(e)}")

    print_header("TEST SUMMARY")
    print(f"Total Endpoints Tested: {total}")
    print(f"Passed: {passed}")
    print(f"Failed: {total - passed}")
    
    if passed == total:
        print("\n=> OUTCOME: All Systems Go! (API Key test passed)")
    else:
        print("\n=> OUTCOME: Some tests failed. Please review the logs.")

if __name__ == '__main__':
    run_tests()
